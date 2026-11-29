use crate::commands::vault::vault_root;
use crate::fs_util::atomic_write;
use crate::rag_chunking::chunk_markdown;
use crate::rag_embed::{embed_text, embed_texts_batched};
use crate::rag_hybrid::hybrid_search;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
#[cfg(test)]
use std::sync::atomic::AtomicUsize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{OnceLock, RwLock};
use std::time::SystemTime;

pub(crate) const EMBED_MODEL_NAME: &str = "nomic-embed-text";
const TOP_K: usize = 5;
pub(crate) const INDEX_VERSION: u32 = 3;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RagChunk {
    pub text: String,
    pub embedding: Vec<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RagNoteEntry {
    pub path: String,
    pub title: String,
    pub content_hash: String,
    pub mtime_secs: u64,
    pub chunks: Vec<RagChunk>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RagIndex {
    pub version: u32,
    pub model: String,
    pub updated_at: String,
    pub vault_path: String,
    pub notes: Vec<RagNoteEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RagStatus {
    pub indexed: bool,
    pub model: String,
    pub chunk_count: usize,
    pub note_count: usize,
    pub updated_at: Option<String>,
    pub index_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RagHit {
    pub path: String,
    pub title: String,
    pub text: String,
    pub score: f32,
}

#[derive(Debug, Clone)]
struct CachedRagIndex {
    index: Arc<RagIndex>,
    index_path: String,
    vault_path: String,
    disk_mtime: u64,
    disk_len: u64,
}

static REINDEX_IN_PROGRESS: AtomicBool = AtomicBool::new(false);
static RAG_CACHE: OnceLock<RwLock<Option<CachedRagIndex>>> = OnceLock::new();

#[cfg(test)]
static DISK_READ_COUNT: AtomicUsize = AtomicUsize::new(0);

/// Garde RAII : une seule opération d'indexation à la fois (y compris en cas de panic).
pub struct ReindexGuard;

impl ReindexGuard {
    pub fn try_acquire() -> Result<Self, String> {
        if REINDEX_IN_PROGRESS
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .is_err()
        {
            return Err("Une indexation RAG est déjà en cours.".into());
        }
        Ok(Self)
    }
}

impl Drop for ReindexGuard {
    fn drop(&mut self) {
        REINDEX_IN_PROGRESS.store(false, Ordering::Release);
        super::rag_incremental::notify_guard_released();
    }
}

pub(crate) fn rag_index_file_exists() -> bool {
    match (index_path(), vault_root()) {
        (Ok(p), _) if p.exists() => true,
        (_, Ok(v)) => legacy_vault_index_path(&v).exists(),
        _ => false,
    }
}

fn rag_cache() -> &'static RwLock<Option<CachedRagIndex>> {
    RAG_CACHE.get_or_init(|| RwLock::new(None))
}

fn invalidate_rag_cache() {
    if let Ok(mut guard) = rag_cache().write() {
        *guard = None;
    }
}

fn index_file_fingerprint(path: &Path) -> Option<(u64, u64)> {
    let meta = fs::metadata(path).ok()?;
    let len = meta.len();
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    Some((mtime, len))
}

fn vault_path_fingerprint(vault_path: &str) -> String {
    format!("{:x}", Sha256::digest(vault_path.as_bytes()))
}

fn legacy_vault_index_path(vault: &Path) -> PathBuf {
    vault.join(".rag").join("index.json")
}

/// Index hors vault : `Documents/CyberScribeNote/rag-index/<hash>/index.json`.
pub(crate) fn index_path_for_vault(vault: &Path) -> Result<PathBuf, String> {
    let vault_str = vault.to_string_lossy();
    let hash = vault_path_fingerprint(&vault_str);
    Ok(crate::commands::config::app_data_dir()?
        .join("rag-index")
        .join(hash)
        .join("index.json"))
}

fn index_path() -> Result<PathBuf, String> {
    index_path_for_vault(&vault_root()?)
}

#[cfg(test)]
pub(crate) fn index_path_for_vault_str(vault: &str) -> Result<PathBuf, String> {
    index_path_for_vault(Path::new(vault))
}

fn content_hash(body: &str) -> String {
    format!("{:x}", Sha256::digest(body.as_bytes()))
}

fn file_mtime_secs(path: &Path) -> u64 {
    fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub(crate) fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    let mut dot = 0.0f32;
    let mut na = 0.0f32;
    let mut nb = 0.0f32;
    for i in 0..a.len() {
        dot += a[i] * b[i];
        na += a[i] * a[i];
        nb += b[i] * b[i];
    }
    let denom = na.sqrt() * nb.sqrt();
    if denom < 1e-9 {
        0.0
    } else {
        dot / denom
    }
}

fn note_title(path: &str, content: &str) -> String {
    for line in content.lines() {
        if let Some(rest) = line.strip_prefix("# ") {
            return rest.trim().to_string();
        }
    }
    path.rsplit('/')
        .next()
        .unwrap_or(path)
        .trim_end_matches(".md")
        .to_string()
}

fn strip_frontmatter(content: &str) -> String {
    crate::frontmatter::strip_yaml_frontmatter(content)
}

pub(crate) fn collect_markdown_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if name.starts_with('.') || name == "_media" || name == "assets" || name == "media" {
            continue;
        }
        if path.is_dir() {
            collect_markdown_files(&path, out);
        } else if path.extension().and_then(|e| e.to_str()) == Some("md") {
            out.push(path);
        }
    }
}

fn read_index_from_disk(path: &Path) -> Option<RagIndex> {
    #[cfg(test)]
    DISK_READ_COUNT.fetch_add(1, Ordering::Relaxed);
    let raw = fs::read_to_string(path).ok()?;
    let idx: RagIndex = serde_json::from_str(&raw).ok()?;
    if idx.version != INDEX_VERSION {
        return None;
    }
    Some(idx)
}

/// Retire les entrées d'une note de l'index (sans toucher aux autres).
pub(crate) fn remove_note_from_index(index: &mut RagIndex, note_path: &str) -> bool {
    let before = index.notes.len();
    index.notes.retain(|n| n.path != note_path);
    before != index.notes.len()
}

/// Retire toutes les notes sous un préfixe de dossier (et le chemin exact s'il est indexé).
pub(crate) fn remove_notes_with_prefix(index: &mut RagIndex, prefix: &str) -> usize {
    let p = prefix.trim_end_matches('/');
    let before = index.notes.len();
    index.notes.retain(|n| {
        if n.path == p {
            return false;
        }
        if p.is_empty() {
            return true;
        }
        let needle = format!("{p}/");
        !n.path.starts_with(&needle)
    });
    before - index.notes.len()
}

fn set_rag_cache(index: &RagIndex, path: &Path, vault_path: &str) {
    let (disk_mtime, disk_len) = index_file_fingerprint(path).unwrap_or((0, 0));
    if let Ok(mut guard) = rag_cache().write() {
        *guard = Some(CachedRagIndex {
            index: Arc::new(index.clone()),
            index_path: path.to_string_lossy().to_string(),
            vault_path: vault_path.to_string(),
            disk_mtime,
            disk_len,
        });
    }
}

fn resolve_index_file(vault: &Path) -> Option<PathBuf> {
    let primary = index_path_for_vault(vault).ok()?;
    if primary.exists() {
        return Some(primary);
    }
    let legacy = legacy_vault_index_path(vault);
    if legacy.exists() {
        return Some(legacy);
    }
    None
}

pub(crate) fn load_index_arc() -> Option<Arc<RagIndex>> {
    let vault = vault_root().ok()?;
    let vault_path = vault.to_string_lossy().to_string();
    let path = resolve_index_file(&vault)?;
    let path_str = path.to_string_lossy().to_string();

    let (disk_mtime, disk_len) = index_file_fingerprint(&path)?;

    if let Ok(guard) = rag_cache().read() {
        if let Some(cached) = guard.as_ref() {
            if cached.index_path == path_str
                && cached.vault_path == vault_path
                && cached.disk_mtime == disk_mtime
                && cached.disk_len == disk_len
            {
                return Some(Arc::clone(&cached.index));
            }
        }
    }

    let idx = read_index_from_disk(&path)?;
    if idx.vault_path != vault_path {
        invalidate_rag_cache();
        return None;
    }

    if path == legacy_vault_index_path(&vault) {
        let migrated = index_path_for_vault(&vault).ok();
        if let Some(target) = migrated {
            if let Err(e) = save_index_bytes(&target, &idx) {
                eprintln!("RAG migration index hors vault : {e}");
            }
        }
    }

    set_rag_cache(&idx, &path, &vault_path);
    Some(
        rag_cache()
            .read()
            .ok()
            .and_then(|g| g.as_ref().map(|c| Arc::clone(&c.index)))
            .unwrap_or_else(|| Arc::new(idx)),
    )
}

pub(crate) fn load_index_cached() -> Option<RagIndex> {
    load_index_arc().map(|arc| (*arc).clone())
}

#[cfg(test)]
pub(crate) fn load_index_at(path: &Path, vault_path: &str) -> Option<RagIndex> {
    let path_str = path.to_string_lossy().to_string();
    if !path.exists() {
        return None;
    }
    let (disk_mtime, disk_len) = index_file_fingerprint(path)?;

    if let Ok(guard) = rag_cache().read() {
        if let Some(cached) = guard.as_ref() {
            if cached.index_path == path_str
                && cached.vault_path == vault_path
                && cached.disk_mtime == disk_mtime
                && cached.disk_len == disk_len
            {
                return Some((*cached.index).clone());
            }
        }
    }

    let idx = read_index_from_disk(path)?;
    if idx.vault_path != vault_path {
        return None;
    }
    set_rag_cache(&idx, path, vault_path);
    Some(idx)
}

fn save_index_bytes(path: &Path, index: &RagIndex) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string(index).map_err(|e| e.to_string())?;
    atomic_write(path, json.as_bytes())
}

pub(crate) fn save_index(index: &RagIndex) -> Result<(), String> {
    let path = index_path()?;
    save_index_bytes(&path, index)?;
    let vault_path = vault_root()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| index.vault_path.clone());
    set_rag_cache(index, &path, &vault_path);
    Ok(())
}

#[cfg(test)]
pub(crate) fn save_index_at(path: &Path, index: &RagIndex) -> Result<(), String> {
    save_index_bytes(path, index)?;
    set_rag_cache(index, path, &index.vault_path);
    Ok(())
}

/// Sauvegarde atomique de l'avancement partiel puis erreur explicite.
pub(crate) fn save_partial_index_and_err(
    vault_str: &str,
    notes: Vec<RagNoteEntry>,
    failed_path: &str,
    cause: &str,
) -> Result<RagStatus, String> {
    let mut sorted = notes;
    sorted.sort_by(|a, b| a.path.cmp(&b.path));
    let index = RagIndex {
        version: INDEX_VERSION,
        model: EMBED_MODEL_NAME.into(),
        updated_at: chrono::Local::now().to_rfc3339(),
        vault_path: vault_str.to_string(),
        notes: sorted,
    };
    let note_count = index.notes.len();
    save_index(&index)?;
    Err(format!(
        "Indexation interrompue sur « {failed_path} » : {cause}. \
         L'index partiel ({note_count} note(s)) a été sauvegardé.",
    ))
}

fn status_from_index(path: &Path, idx: Option<RagIndex>) -> RagStatus {
    match idx {
        Some(idx) => {
            let chunk_count: usize = idx.notes.iter().map(|n| n.chunks.len()).sum();
            RagStatus {
                indexed: chunk_count > 0,
                model: idx.model,
                chunk_count,
                note_count: idx.notes.len(),
                updated_at: Some(idx.updated_at),
                index_path: path.to_string_lossy().to_string(),
            }
        }
        None => RagStatus {
            indexed: false,
            model: EMBED_MODEL_NAME.into(),
            chunk_count: 0,
            note_count: 0,
            updated_at: None,
            index_path: path.to_string_lossy().to_string(),
        },
    }
}

pub(crate) async fn build_note_entry(
    client: &reqwest::Client,
    _root: &Path,
    file: &Path,
    relative: &str,
    prior: &HashMap<String, RagNoteEntry>,
) -> Result<Option<RagNoteEntry>, String> {
    let Ok(raw) = fs::read_to_string(file) else {
        return Ok(None);
    };
    let body = strip_frontmatter(&raw);
    let hash = content_hash(&body);
    let mtime = file_mtime_secs(file);

    if let Some(prev) = prior.get(relative) {
        if prev.content_hash == hash && prev.mtime_secs == mtime && !prev.chunks.is_empty() {
            return Ok(Some(prev.clone()));
        }
    }

    let title = note_title(relative, &body);
    let pieces = chunk_markdown(&body);
    if pieces.is_empty() {
        return Ok(None);
    }

    let prefixed: Vec<String> = pieces
        .iter()
        .map(|p| crate::rag_embed::prefix_for_embed(EMBED_MODEL_NAME, p, false))
        .collect();
    let embeddings = embed_texts_batched(client, EMBED_MODEL_NAME, &prefixed).await?;
    if embeddings.len() != pieces.len() {
        return Err("Embeddings batch incomplet".into());
    }

    let mut chunks = Vec::new();
    for (piece, embedding) in pieces.into_iter().zip(embeddings) {
        chunks.push(RagChunk {
            text: piece,
            embedding,
        });
    }

    Ok(Some(RagNoteEntry {
        path: relative.to_string(),
        title,
        content_hash: hash,
        mtime_secs: mtime,
        chunks,
    }))
}

#[tauri::command]
pub fn rag_status() -> Result<RagStatus, String> {
    let vault = vault_root()?;
    let path = index_path_for_vault(&vault)?;
    Ok(status_from_index(&path, load_index_cached()))
}

#[tauri::command]
pub fn rag_remove_note(note_path: String) -> Result<RagStatus, String> {
    let _guard = ReindexGuard::try_acquire()?;
    let mut index = load_index_cached().unwrap_or(RagIndex {
        version: INDEX_VERSION,
        model: EMBED_MODEL_NAME.into(),
        updated_at: String::new(),
        vault_path: vault_root()?.to_string_lossy().to_string(),
        notes: vec![],
    });
    remove_note_from_index(&mut index, &note_path);
    index.updated_at = chrono::Local::now().to_rfc3339();
    save_index(&index)?;
    rag_status()
}

#[tauri::command]
pub async fn rag_reindex_note(note_path: String) -> Result<RagStatus, String> {
    let _guard = ReindexGuard::try_acquire()?;
    let root = vault_root()?;
    if !crate::commands::vault::is_safe_vault_relative(&note_path) {
        return Err("Accès refusé : chemin hors du vault".into());
    }
    let file = root.join(&note_path);
    if !file.is_file() {
        return Err(format!("Note introuvable : {note_path}"));
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;

    let mut index = load_index_cached().unwrap_or(RagIndex {
        version: INDEX_VERSION,
        model: EMBED_MODEL_NAME.into(),
        updated_at: String::new(),
        vault_path: root.to_string_lossy().to_string(),
        notes: vec![],
    });

    let prior: HashMap<String, RagNoteEntry> = index
        .notes
        .iter()
        .cloned()
        .map(|n| (n.path.clone(), n))
        .collect();

    remove_note_from_index(&mut index, &note_path);

    if let Some(entry) = build_note_entry(&client, &root, &file, &note_path, &prior).await? {
        index.notes.push(entry);
        index.notes.sort_by(|a, b| a.path.cmp(&b.path));
    }

    index.updated_at = chrono::Local::now().to_rfc3339();
    index.vault_path = root.to_string_lossy().to_string();
    index.model = EMBED_MODEL_NAME.into();
    save_index(&index)?;
    rag_status()
}

#[tauri::command]
pub async fn rag_reindex() -> Result<RagStatus, String> {
    let _guard = ReindexGuard::try_acquire()?;
    let root = vault_root()?;
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let mut files = Vec::new();
    collect_markdown_files(&root, &mut files);

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;

    let _ = embed_text(&client, EMBED_MODEL_NAME, "ping cyberscribe rag", false).await?;

    let existing = load_index_cached().unwrap_or(RagIndex {
        version: INDEX_VERSION,
        model: EMBED_MODEL_NAME.into(),
        updated_at: String::new(),
        vault_path: root.to_string_lossy().to_string(),
        notes: vec![],
    });

    let vault_str = root.to_string_lossy().to_string();
    let same_vault = existing.vault_path == vault_str;
    let mut prior: HashMap<String, RagNoteEntry> = HashMap::new();
    if same_vault {
        for note in existing.notes {
            prior.insert(note.path.clone(), note);
        }
    }

    let mut notes: Vec<RagNoteEntry> = Vec::new();

    for file in files {
        let relative = file
            .strip_prefix(&root)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        if relative.is_empty() {
            continue;
        }

        match build_note_entry(&client, &root, &file, &relative, &prior).await {
            Ok(Some(entry)) => notes.push(entry),
            Ok(None) => {}
            Err(e) => return save_partial_index_and_err(&vault_str, notes, &relative, &e),
        }
    }

    notes.sort_by(|a, b| a.path.cmp(&b.path));

    let index = RagIndex {
        version: INDEX_VERSION,
        model: EMBED_MODEL_NAME.into(),
        updated_at: chrono::Local::now().to_rfc3339(),
        vault_path: vault_str,
        notes,
    };
    save_index(&index)?;
    rag_status()
}

#[tauri::command]
pub async fn rag_query(
    query: String,
    top_k: Option<usize>,
    exclude_path: Option<String>,
) -> Result<Vec<RagHit>, String> {
    let q = query.trim();
    if q.len() < 8 {
        return Ok(vec![]);
    }

    let index = load_index_arc().ok_or_else(|| {
        "Index RAG absent — lancez « Indexer le vault » dans Réglages.".to_string()
    })?;
    if index.notes.is_empty() {
        return Ok(vec![]);
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())?;
    let query_vec = embed_text(&client, EMBED_MODEL_NAME, q, true).await?;

    let exclude = exclude_path.unwrap_or_default();
    let k = top_k.unwrap_or(TOP_K).clamp(1, 12);

    Ok(hybrid_search(q, &query_vec, &index, &exclude, k))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    static RAG_TEST_LOCK: Mutex<()> = Mutex::new(());

    fn rag_test_lock() -> std::sync::MutexGuard<'static, ()> {
        RAG_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn sample_chunk(n: u8) -> RagChunk {
        RagChunk {
            text: format!("chunk-{n}"),
            embedding: vec![1.0, 0.0, n as f32],
        }
    }

    fn sample_note(path: &str, n: u8) -> RagNoteEntry {
        RagNoteEntry {
            path: path.to_string(),
            title: path.to_string(),
            content_hash: format!("hash-{n}"),
            mtime_secs: 1,
            chunks: vec![sample_chunk(n)],
        }
    }

    fn sample_index(notes: Vec<RagNoteEntry>) -> RagIndex {
        RagIndex {
            version: INDEX_VERSION,
            model: EMBED_MODEL_NAME.into(),
            updated_at: "2020-01-01T00:00:00".into(),
            vault_path: "/tmp/rag-test-vault".into(),
            notes,
        }
    }

    #[test]
    fn content_hash_is_stable() {
        assert_eq!(content_hash("hello"), content_hash("hello"));
        assert_ne!(content_hash("a"), content_hash("b"));
    }

    #[test]
    fn reindex_guard_blocks_second_acquire() {
        let _lock = rag_test_lock();
        let first = ReindexGuard::try_acquire();
        assert!(first.is_ok());
        let second = ReindexGuard::try_acquire();
        assert!(matches!(second.as_ref(), Err(msg) if msg.contains("déjà en cours")));
        drop(first.unwrap());
        assert!(ReindexGuard::try_acquire().is_ok());
    }

    #[test]
    fn remove_notes_with_prefix_strips_folder_tree() {
        let mut index = sample_index(vec![
            sample_note("proj/a.md", 1),
            sample_note("proj/sub/b.md", 2),
            sample_note("other/c.md", 3),
        ]);
        let removed = remove_notes_with_prefix(&mut index, "proj");
        assert_eq!(removed, 2);
        assert_eq!(index.notes.len(), 1);
        assert_eq!(index.notes[0].path, "other/c.md");
    }

    #[test]
    fn remove_note_from_index_only_targets_path() {
        let mut index = sample_index(vec![
            sample_note("a.md", 1),
            sample_note("b.md", 2),
            sample_note("c.md", 3),
        ]);
        assert!(remove_note_from_index(&mut index, "b.md"));
        assert_eq!(index.notes.len(), 2);
        assert!(index.notes.iter().any(|n| n.path == "a.md"));
        assert!(index.notes.iter().any(|n| n.path == "c.md"));
        assert!(!index.notes.iter().any(|n| n.path == "b.md"));
        assert!(index.notes.iter().all(|n| n.chunks.len() == 1));
    }

    #[test]
    fn partial_save_persists_notes_already_processed() {
        let _lock = rag_test_lock();
        let dir = std::env::temp_dir().join(format!("rag_partial_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("index.json");
        let vault = "/tmp/rag-test-vault";
        let notes = vec![sample_note("ok1.md", 1), sample_note("ok2.md", 2)];

        let err = save_index_at(
            &path,
            &RagIndex {
                version: INDEX_VERSION,
                model: EMBED_MODEL_NAME.into(),
                updated_at: "partial".into(),
                vault_path: vault.into(),
                notes: notes.clone(),
            },
        )
        .err();
        assert!(err.is_none());

        invalidate_rag_cache();
        let loaded = read_index_from_disk(&path).expect("index partiel lisible");
        assert_eq!(loaded.notes.len(), 2);
        assert!(loaded.notes.iter().any(|n| n.path == "ok1.md"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn vault_index_path_is_stable_per_vault() {
        let a = vault_path_fingerprint("/tmp/vault-a");
        let b = vault_path_fingerprint("/tmp/vault-b");
        assert_eq!(a, vault_path_fingerprint("/tmp/vault-a"));
        assert_ne!(a, b);
        assert_eq!(a.len(), 64);
    }

    #[test]
    fn markdown_chunking_used_for_notes() {
        let body = "# Titre\n\n```\ncode block\n```\n\nParagraphe avec été.";
        let chunks = chunk_markdown(body);
        assert!(!chunks.is_empty());
        assert!(chunks.iter().any(|c| c.contains("code block")));
        assert!(chunks.iter().any(|c| c.contains("été")));
    }

    #[test]
    fn memory_cache_avoids_redundant_disk_reads() {
        let _lock = rag_test_lock();
        let dir = std::env::temp_dir().join(format!("rag_cache_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("index.json");
        let vault = "/tmp/rag-cache-vault";
        let mut initial = sample_index(vec![sample_note("only.md", 9)]);
        initial.vault_path = vault.into();
        save_index_at(&path, &initial).unwrap();
        invalidate_rag_cache();
        DISK_READ_COUNT.store(0, Ordering::Relaxed);

        let first = load_index_at(&path, vault).expect("premier chargement");
        assert_eq!(DISK_READ_COUNT.load(Ordering::Relaxed), 1);

        let second = load_index_at(&path, vault).expect("deuxième chargement via cache");
        assert_eq!(DISK_READ_COUNT.load(Ordering::Relaxed), 1);
        assert_eq!(first.notes[0].path, second.notes[0].path);

        invalidate_rag_cache();
        let mut updated = sample_index(vec![sample_note("only.md", 9), sample_note("new.md", 8)]);
        updated.vault_path = vault.into();
        save_index_at(&path, &updated).unwrap();
        invalidate_rag_cache();
        DISK_READ_COUNT.store(0, Ordering::Relaxed);
        let refreshed = load_index_at(&path, vault).expect("rechargement après invalidation");
        assert_eq!(DISK_READ_COUNT.load(Ordering::Relaxed), 1);
        assert_eq!(refreshed.notes.len(), 2);
        let _ = fs::remove_dir_all(&dir);
    }
}
