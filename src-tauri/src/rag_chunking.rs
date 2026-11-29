//! Découpage Markdown pour le RAG (titres, fil d'Ariane, blocs de code, UTF-8).

const DEFAULT_MAX_CHARS: usize = 700;
const DEFAULT_OVERLAP: usize = 80;
const MIN_CHUNK_CHARS: usize = 40;

#[derive(Debug, Clone, PartialEq, Eq)]
enum Block {
    Heading { level: u8, line: String },
    Code(String),
    Text(String),
}

fn parse_blocks(body: &str) -> Vec<Block> {
    let mut blocks = Vec::new();
    let mut in_code = false;
    let mut code_buf = String::new();
    let mut para_buf = String::new();

    let flush_para = |blocks: &mut Vec<Block>, para_buf: &mut String| {
        let t = para_buf.trim();
        if !t.is_empty() {
            blocks.push(Block::Text(t.to_string()));
        }
        para_buf.clear();
    };

    for line in body.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("```") {
            if in_code {
                code_buf.push('\n');
                code_buf.push_str(line);
                blocks.push(Block::Code(code_buf.clone()));
                code_buf.clear();
                in_code = false;
            } else {
                flush_para(&mut blocks, &mut para_buf);
                in_code = true;
                code_buf = line.to_string();
            }
            continue;
        }

        if in_code {
            if !code_buf.is_empty() {
                code_buf.push('\n');
            }
            code_buf.push_str(line);
            continue;
        }

        let hashes = trimmed.chars().take_while(|c| *c == '#').count();
        if (1..=6).contains(&hashes) {
            let title = trimmed[hashes..].trim();
            if !title.is_empty() {
                flush_para(&mut blocks, &mut para_buf);
                blocks.push(Block::Heading {
                    level: hashes as u8,
                    line: line.trim().to_string(),
                });
                continue;
            }
        }

        if trimmed.is_empty() {
            flush_para(&mut blocks, &mut para_buf);
            continue;
        }

        if !para_buf.is_empty() {
            para_buf.push('\n');
        }
        para_buf.push_str(line);
    }

    if in_code && !code_buf.is_empty() {
        blocks.push(Block::Code(code_buf));
    } else {
        flush_para(&mut blocks, &mut para_buf);
    }

    blocks
}

fn breadcrumb_from_stack(stack: &[String]) -> String {
    stack.join(" > ")
}

fn char_len(s: &str) -> usize {
    s.chars().count()
}

fn slice_by_chars(s: &str, start: usize, end: usize) -> String {
    s.chars().skip(start).take(end.saturating_sub(start)).collect()
}

/// Découpe le corps Markdown (sans frontmatter) en morceaux indexables, avec fil d'Ariane.
pub fn chunk_markdown(body: &str) -> Vec<String> {
    chunk_markdown_with_limits(body, DEFAULT_MAX_CHARS, DEFAULT_OVERLAP)
}

pub fn chunk_markdown_with_limits(body: &str, max_chars: usize, overlap: usize) -> Vec<String> {
    let cleaned = body.trim();
    if cleaned.is_empty() {
        return vec![];
    }

    let blocks = parse_blocks(cleaned);
    if blocks.is_empty() {
        return vec![];
    }

    let mut stack: Vec<String> = Vec::new();
    let mut segments: Vec<(String, String)> = Vec::new();

    for block in blocks {
        match block {
            Block::Heading { level, line } => {
                let title = line
                    .trim_start_matches('#')
                    .trim()
                    .to_string();
                let idx = (level as usize).saturating_sub(1);
                if idx < stack.len() {
                    stack.truncate(idx);
                }
                stack.push(title);
                let crumb = breadcrumb_from_stack(&stack);
                segments.push((crumb, line));
            }
            Block::Code(code) => {
                let crumb = breadcrumb_from_stack(&stack);
                segments.push((crumb, code));
            }
            Block::Text(text) => {
                let crumb = breadcrumb_from_stack(&stack);
                segments.push((crumb, text));
            }
        }
    }

    let mut chunks: Vec<String> = Vec::new();
    let mut current_crumb = String::new();
    let mut current_body = String::new();

    let flush = |chunks: &mut Vec<String>, crumb: &str, body: &mut String| {
        let piece = body.trim();
        if char_len(piece) >= MIN_CHUNK_CHARS {
            let prefixed = if crumb.is_empty() {
                piece.to_string()
            } else {
                format!("[{crumb}]\n{piece}")
            };
            chunks.push(prefixed);
        }
        body.clear();
    };

    for (crumb, text) in segments {
        let segment_len = char_len(&text);
        if segment_len > max_chars {
            flush(&mut chunks, &current_crumb, &mut current_body);
            current_crumb = crumb.clone();
            let mut start = 0;
            let total = segment_len;
            while start < total {
                let mut end = (start + max_chars).min(total);
                if end < total {
                    let window_start = start + max_chars / 2;
                    let window: Vec<char> = slice_by_chars(&text, window_start, end).chars().collect();
                    if let Some(rel) = window.iter().rposition(|c| c.is_whitespace()) {
                        end = window_start + rel + 1;
                    }
                }
                let piece = slice_by_chars(&text, start, end);
                let prefixed = if crumb.is_empty() {
                    piece.clone()
                } else {
                    format!("[{crumb}]\n{piece}")
                };
                if char_len(piece.trim()) >= MIN_CHUNK_CHARS {
                    chunks.push(prefixed.trim().to_string());
                }
                if end >= total {
                    break;
                }
                start = end.saturating_sub(overlap);
                if start >= end {
                    start = end;
                }
            }
            current_crumb.clear();
            continue;
        }

        let combined_len = char_len(&current_body) + if current_body.is_empty() { 0 } else { 1 } + segment_len;
        let crumb_changed = !crumb.is_empty() && crumb != current_crumb;

        if !current_body.is_empty() && (crumb_changed || combined_len > max_chars) {
            flush(&mut chunks, &current_crumb, &mut current_body);
        }

        if current_body.is_empty() {
            current_crumb = crumb;
        }

        if !current_body.is_empty() {
            current_body.push('\n');
        }
        current_body.push_str(&text);
    }

    flush(&mut chunks, &current_crumb, &mut current_body);

    if chunks.is_empty() && char_len(cleaned) >= MIN_CHUNK_CHARS {
        chunks.push(cleaned.to_string());
    }

    chunks
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_code_fence_as_single_piece() {
        let body = "# Titre\n\nIntro.\n\n```rust\nfn main() {\n    println!(\"été\");\n}\n```\n\nSuite.";
        let chunks = chunk_markdown(body);
        assert!(chunks.iter().any(|c| c.contains("```rust")));
        let code_chunks: Vec<_> = chunks
            .iter()
            .filter(|c| c.contains("fn main"))
            .collect();
        assert_eq!(code_chunks.len(), 1);
        assert!(code_chunks[0].contains("println"));
    }

    #[test]
    fn breadcrumb_tracks_headings() {
        let pad = "détail ".repeat(120);
        let body = format!("# Racine\n\n## Section\n\n{pad}\n\n### Sous\n\nFin.");
        let chunks = chunk_markdown(&body);
        assert!(
            chunks
                .iter()
                .any(|c| c.contains("[Racine > Section") || c.contains("[Racine > Section > Sous")),
            "chunks: {chunks:?}"
        );
    }

    #[test]
    fn utf8_accented_chars_never_split_mid_char() {
        let word = "é".repeat(200);
        let body = format!("# T\n\n{word}");
        let chunks = chunk_markdown_with_limits(&body, 80, 10);
        for ch in chunks {
            assert!(std::str::from_utf8(ch.as_bytes()).is_ok());
            let expected_terminated = ch.chars().filter(|c| *c == 'é').count();
            assert!(expected_terminated > 0);
        }
    }

    #[test]
    fn empty_body_yields_no_chunks() {
        assert!(chunk_markdown("   ").is_empty());
    }
}