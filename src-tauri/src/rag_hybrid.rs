//! Recherche hybride BM25 + vecteur (RRF) avec dédoublonnage par note.

use crate::commands::rag::{cosine_similarity, RagChunk, RagHit, RagIndex, RagNoteEntry};
use std::collections::{HashMap, HashSet};

const RRF_K: f32 = 60.0;
const BM25_K1: f32 = 1.5;
const BM25_B: f32 = 0.75;
const VECTOR_SCORE_FLOOR: f32 = 0.12;
pub const MAX_CHUNKS_PER_NOTE: usize = 2;

fn fold_fr_char(c: char) -> char {
    let lower = c.to_ascii_lowercase();
    match lower {
        'à' | 'â' | 'ä' | 'á' | 'ã' | 'å' => 'a',
        'ç' => 'c',
        'é' | 'è' | 'ê' | 'ë' => 'e',
        'î' | 'ï' | 'í' => 'i',
        'ô' | 'ö' | 'ó' | 'õ' => 'o',
        'ù' | 'û' | 'ü' | 'ú' => 'u',
        'ÿ' => 'y',
        other => other,
    }
}

fn fold_fr_token(token: &str) -> String {
    token.chars().map(fold_fr_char).collect()
}

pub fn tokenize_fr(text: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();

    for ch in text.to_lowercase().chars() {
        if ch.is_alphanumeric() {
            current.push(ch);
        } else if !current.is_empty() {
            let folded = fold_fr_token(&current);
            if folded.len() >= 2 {
                tokens.push(folded);
            }
            current.clear();
        }
    }
    if !current.is_empty() {
        let folded = fold_fr_token(&current);
        if folded.len() >= 2 {
            tokens.push(folded);
        }
    }
    tokens
}

struct ChunkRef<'a> {
    note: &'a RagNoteEntry,
    chunk: &'a RagChunk,
    chunk_idx: usize,
    global_id: usize,
}

fn collect_chunks<'a>(index: &'a RagIndex, exclude_path: &str) -> Vec<ChunkRef<'a>> {
    let mut out = Vec::new();
    let mut gid = 0usize;
    for note in &index.notes {
        if !exclude_path.is_empty() && note.path == exclude_path {
            continue;
        }
        for (i, chunk) in note.chunks.iter().enumerate() {
            out.push(ChunkRef {
                note,
                chunk,
                chunk_idx: i,
                global_id: gid,
            });
            gid += 1;
        }
    }
    out
}

fn idf(df: usize, n_docs: usize) -> f32 {
    let n = n_docs.max(1) as f32;
    let d = df.max(1) as f32;
    ((n - d + 0.5) / (d + 0.5) + 1.0).ln()
}

fn bm25_score(
    query_terms: &[String],
    doc_terms: &[String],
    doc_len: usize,
    avgdl: f32,
    df: &HashMap<String, usize>,
    n_docs: usize,
) -> f32 {
    if query_terms.is_empty() || doc_terms.is_empty() {
        return 0.0;
    }

    let mut tf: HashMap<&str, usize> = HashMap::new();
    for t in doc_terms {
        *tf.entry(t.as_str()).or_default() += 1;
    }

    let dl = doc_len as f32;
    let mut score = 0.0f32;

    for term in query_terms {
        let freq = *tf.get(term.as_str()).unwrap_or(&0) as f32;
        if freq == 0.0 {
            continue;
        }
        let idf_v = idf(*df.get(term.as_str()).unwrap_or(&1), n_docs);
        let denom = freq + BM25_K1 * (1.0 - BM25_B + BM25_B * dl / avgdl.max(1.0));
        score += idf_v * (freq * (BM25_K1 + 1.0) / denom);
    }
    score
}

fn rank_by_bm25(chunks: &[ChunkRef<'_>], query: &str) -> Vec<(usize, f32)> {
    let query_terms = tokenize_fr(query);
    if query_terms.is_empty() {
        return vec![];
    }

    let docs: Vec<Vec<String>> = chunks
        .iter()
        .map(|c| tokenize_fr(&c.chunk.text))
        .collect();
    let lens: Vec<usize> = docs.iter().map(|d| d.len()).collect();
    let avgdl = lens.iter().sum::<usize>() as f32 / lens.len().max(1) as f32;

    let mut df: HashMap<String, usize> = HashMap::new();
    for doc in &docs {
        let unique: HashSet<&String> = doc.iter().collect();
        for t in unique {
            *df.entry((*t).clone()).or_default() += 1;
        }
    }

    let n_docs = docs.len();
    let mut scored: Vec<(usize, f32)> = chunks
        .iter()
        .enumerate()
        .map(|(i, c)| {
            let s = bm25_score(&query_terms, &docs[i], lens[i], avgdl, &df, n_docs);
            (c.global_id, s)
        })
        .filter(|(_, s)| *s > 0.0)
        .collect();

    scored.sort_by(|a, b| {
        b.1.partial_cmp(&a.1)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.0.cmp(&b.0))
    });
    scored
}

fn rank_by_vector(chunks: &[ChunkRef<'_>], query_vec: &[f32]) -> Vec<(usize, f32)> {
    let mut scored: Vec<(usize, f32)> = chunks
        .iter()
        .map(|c| (c.global_id, cosine_similarity(query_vec, &c.chunk.embedding)))
        .filter(|(_, s)| *s >= VECTOR_SCORE_FLOOR)
        .collect();

    scored.sort_by(|a, b| {
        b.1.partial_cmp(&a.1)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.0.cmp(&b.0))
    });
    scored
}

fn reciprocal_rank_fusion(ranks: &[Vec<usize>]) -> HashMap<usize, f32> {
    let mut scores: HashMap<usize, f32> = HashMap::new();
    for list in ranks {
        for (rank, &id) in list.iter().enumerate() {
            *scores.entry(id).or_default() += 1.0 / (RRF_K + rank as f32 + 1.0);
        }
    }
    scores
}

fn dedupe_by_note(
    ordered_ids: Vec<(usize, f32)>,
    chunks: &[ChunkRef<'_>],
    top_k: usize,
) -> Vec<(usize, f32)> {
    let mut per_note: HashMap<&str, usize> = HashMap::new();
    let mut out = Vec::new();

    for (id, score) in ordered_ids {
        let Some(cr) = chunks.iter().find(|c| c.global_id == id) else {
            continue;
        };
        let count = per_note.entry(cr.note.path.as_str()).or_default();
        if *count >= MAX_CHUNKS_PER_NOTE {
            continue;
        }
        *count += 1;
        out.push((id, score));
        if out.len() >= top_k {
            break;
        }
    }
    out
}

pub fn hybrid_search(
    query: &str,
    query_vec: &[f32],
    index: &RagIndex,
    exclude_path: &str,
    top_k: usize,
) -> Vec<RagHit> {
    let chunks = collect_chunks(index, exclude_path);
    if chunks.is_empty() {
        return vec![];
    }

    let bm25 = rank_by_bm25(&chunks, query);
    let vector = rank_by_vector(&chunks, query_vec);

    let bm25_ids: Vec<usize> = bm25.iter().map(|(id, _)| *id).collect();
    let vector_ids: Vec<usize> = vector.iter().map(|(id, _)| *id).collect();
    let fused = reciprocal_rank_fusion(&[bm25_ids, vector_ids]);

    let mut ordered: Vec<(usize, f32)> = fused.into_iter().collect();
    ordered.sort_by(|a, b| {
        b.1.partial_cmp(&a.1)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.0.cmp(&b.0))
    });

    let picked = dedupe_by_note(ordered, &chunks, top_k);
    let id_to_chunk: HashMap<usize, &ChunkRef<'_>> = chunks
        .iter()
        .map(|c| (c.global_id, c))
        .collect();

    picked
        .into_iter()
        .filter_map(|(id, score)| {
            let c = id_to_chunk.get(&id)?;
            Some(RagHit {
                path: c.note.path.clone(),
                title: c.note.title.clone(),
                text: c.chunk.text.clone(),
                score,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::rag::{RagChunk, RagNoteEntry};

    fn note_with_text(path: &str, text: &str, emb: Vec<f32>) -> RagNoteEntry {
        RagNoteEntry {
            path: path.into(),
            title: path.into(),
            content_hash: "h".into(),
            mtime_secs: 1,
            chunks: vec![RagChunk {
                text: text.into(),
                embedding: emb,
            }],
        }
    }

  #[test]
    fn rrf_prefers_chunks_strong_in_both_signals() {
        let index = RagIndex {
            version: 3,
            model: "nomic-embed-text".into(),
            updated_at: String::new(),
            vault_path: "/v".into(),
            notes: vec![
                note_with_text("a.md", "gouvernance projet alpha", vec![1.0, 0.0, 0.0]),
                note_with_text("b.md", "recette cuisine unrelated", vec![0.0, 1.0, 0.0]),
            ],
        };
        let query_vec = vec![1.0, 0.0, 0.0];
        let hits = hybrid_search("gouvernance alpha", &query_vec, &index, "", 3);
        assert!(!hits.is_empty());
        assert_eq!(hits[0].path, "a.md");
    }

    #[test]
    fn dedupes_to_max_two_chunks_per_note() {
        let index = RagIndex {
            version: 3,
            model: "nomic-embed-text".into(),
            updated_at: String::new(),
            vault_path: "/v".into(),
            notes: vec![RagNoteEntry {
                path: "one.md".into(),
                title: "one".into(),
                content_hash: "h".into(),
                mtime_secs: 1,
                chunks: vec![
                    RagChunk {
                        text: "alpha bravo".into(),
                        embedding: vec![1.0, 0.0],
                    },
                    RagChunk {
                        text: "alpha charlie".into(),
                        embedding: vec![0.9, 0.1],
                    },
                    RagChunk {
                        text: "alpha delta".into(),
                        embedding: vec![0.85, 0.15],
                    },
                ],
            }],
        };
        let hits = hybrid_search("alpha", &[1.0, 0.0], &index, "", 5);
        assert!(hits.len() <= MAX_CHUNKS_PER_NOTE);
    }

    #[test]
    fn french_tokenization_folds_accents() {
        let t = tokenize_fr("Éléphant élégant");
        assert!(t.contains(&"elephant".to_string()));
        assert!(t.contains(&"elegant".to_string()));
    }
}