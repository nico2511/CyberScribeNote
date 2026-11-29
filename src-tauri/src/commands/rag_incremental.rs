//! File d'attente légère pour mises à jour RAG incrémentales (hooks vault).

use crate::commands::rag::{
    build_note_entry, collect_markdown_files, load_index_cached, rag_index_file_exists,
    remove_note_from_index, remove_notes_with_prefix, save_index, ReindexGuard, RagIndex,
};
use crate::commands::vault::{is_safe_vault_relative, vault_root};
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

const DEBOUNCE_MS: u64 = 1500;

#[derive(Debug, Clone, PartialEq, Eq)]
enum QueuedOp {
    RemoveNote(String),
    RemovePrefix(String),
    ReindexNote(String),
    MoveNote { from: String, to: String },
}

struct QueueState {
    ops: VecDeque<QueuedOp>,
    debounce_gen: HashMap<String, u64>,
    next_gen: u64,
}

static QUEUE: OnceLock<Mutex<QueueState>> = OnceLock::new();
static WORKER_ACTIVE: AtomicBool = AtomicBool::new(false);

fn queue_state() -> &'static Mutex<QueueState> {
    QUEUE.get_or_init(|| {
        Mutex::new(QueueState {
            ops: VecDeque::new(),
            debounce_gen: HashMap::new(),
            next_gen: 0,
        })
    })
}

fn log_err(context: &str, err: &str) {
    eprintln!("RAG incrémental ({context}): {err}");
}

pub(crate) fn notify_guard_released() {
    wake_worker();
}

/// Fusionne les opérations en file : une seule réindexation par chemin, retrait avant réindex.
fn coalesce_push(ops: &mut VecDeque<QueuedOp>, op: QueuedOp) {
    match &op {
        QueuedOp::ReindexNote(path) => {
            ops.retain(|x| !matches!(x, QueuedOp::ReindexNote(p) if p == path));
            ops.push_back(op);
        }
        QueuedOp::RemoveNote(path) => {
            ops.retain(|x| !matches!(x, QueuedOp::ReindexNote(p) if p == path));
            ops.push_back(op);
        }
        QueuedOp::MoveNote { from, to } => {
            ops.retain(|x| match x {
                QueuedOp::ReindexNote(p) => p != from && p != to,
                QueuedOp::RemoveNote(p) => p != from,
                _ => true,
            });
            ops.push_back(op);
        }
        _ => ops.push_back(op),
    }
}

fn enqueue(op: QueuedOp) {
    if let Ok(mut st) = queue_state().lock() {
        coalesce_push(&mut st.ops, op);
    }
    wake_worker();
}

async fn sleep_ms(ms: u64) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(Duration::from_millis(ms));
    })
    .await;
}

fn wake_worker() {
    if WORKER_ACTIVE
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return;
    }
    tauri::async_runtime::spawn(worker_loop());
}

async fn worker_loop() {
    loop {
        let op = queue_state()
            .lock()
            .ok()
            .and_then(|mut st| st.ops.pop_front());

        let Some(op) = op else {
            WORKER_ACTIVE.store(false, Ordering::Release);
            let has_more = queue_state()
                .lock()
                .map(|st| !st.ops.is_empty())
                .unwrap_or(false);
            if has_more
                && WORKER_ACTIVE
                    .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
                    .is_ok()
            {
                continue;
            }
            return;
        };

        let guard = match ReindexGuard::try_acquire() {
            Ok(g) => g,
            Err(_) => {
                if let Ok(mut st) = queue_state().lock() {
                    coalesce_push(&mut st.ops, op);
                }
                sleep_ms(400).await;
                continue;
            }
        };
        match op {
            QueuedOp::RemoveNote(path) => {
                if let Err(e) = remove_note_disk(&path) {
                    log_err(&format!("remove {path}"), &e);
                }
            }
            QueuedOp::RemovePrefix(prefix) => {
                if let Err(e) = remove_prefix_disk(&prefix) {
                    log_err(&format!("remove-prefix {prefix}"), &e);
                }
            }
            QueuedOp::ReindexNote(path) => {
                if let Err(e) = reindex_note_disk(&path).await {
                    log_err(&format!("reindex {path}"), &e);
                }
            }
            QueuedOp::MoveNote { from, to } => {
                if let Err(e) = remove_note_disk(&from) {
                    log_err(&format!("move-remove {from}"), &e);
                }
                if let Err(e) = reindex_note_disk(&to).await {
                    log_err(&format!("move-reindex {to}"), &e);
                }
            }
        }
        drop(guard);
    }
}

fn remove_note_disk(note_path: &str) -> Result<(), String> {
    if !rag_index_file_exists() {
        return Ok(());
    }
    let Some(mut index) = load_index_cached() else {
        return Ok(());
    };
    remove_note_from_index(&mut index, note_path);
    touch_and_save(&mut index)
}

fn remove_prefix_disk(prefix: &str) -> Result<(), String> {
    if !rag_index_file_exists() {
        return Ok(());
    }
    let Some(mut index) = load_index_cached() else {
        return Ok(());
    };
    remove_notes_with_prefix(&mut index, prefix);
    touch_and_save(&mut index)
}

fn touch_and_save(index: &mut RagIndex) -> Result<(), String> {
    index.updated_at = chrono::Local::now().to_rfc3339();
    save_index(index)
}

async fn reindex_note_disk(note_path: &str) -> Result<(), String> {
    if !rag_index_file_exists() {
        return Ok(());
    }
    let root = vault_root()?;
    if !is_safe_vault_relative(note_path) {
        return Err("chemin hors vault".into());
    }
    let file = root.join(note_path);
    if !file.is_file() {
        return Ok(());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;

    let mut index = load_index_cached().ok_or("index illisible")?;

    let prior: HashMap<String, _> = index
        .notes
        .iter()
        .cloned()
        .map(|n| (n.path.clone(), n))
        .collect();

    remove_note_from_index(&mut index, note_path);

    if let Some(entry) = build_note_entry(&client, &root, &file, note_path, &prior).await? {
        index.notes.push(entry);
        index.notes.sort_by(|a, b| a.path.cmp(&b.path));
    }

    index.updated_at = chrono::Local::now().to_rfc3339();
    index.vault_path = root.to_string_lossy().to_string();
    save_index(&index)
}

pub(crate) fn on_write_note(relative_path: &str) {
    if !rag_index_file_exists() {
        return;
    }
    if !relative_path.to_lowercase().ends_with(".md") {
        return;
    }
  let path = relative_path.replace('\\', "/");
    let gen = {
        let Ok(mut st) = queue_state().lock() else {
            return;
        };
        st.next_gen += 1;
        let g = st.next_gen;
        st.debounce_gen.insert(path.clone(), g);
        g
    };
    tauri::async_runtime::spawn(async move {
        sleep_ms(DEBOUNCE_MS).await;
        let fire = queue_state()
            .lock()
            .ok()
            .and_then(|st| st.debounce_gen.get(&path).copied())
            == Some(gen);
        if !fire {
            return;
        }
        if let Ok(mut st) = queue_state().lock() {
            st.debounce_gen.remove(&path);
        }
        enqueue(QueuedOp::ReindexNote(path));
    });
}

pub(crate) fn on_delete_item(relative_path: &str, is_dir: bool) {
    if !rag_index_file_exists() {
        return;
    }
    let p = relative_path.replace('\\', "/");
    if is_dir {
        enqueue(QueuedOp::RemovePrefix(p));
        return;
    }
    if !p.to_lowercase().ends_with(".md") {
        return;
    }
    if let Ok(mut st) = queue_state().lock() {
        st.debounce_gen.remove(&p);
    }
    enqueue(QueuedOp::RemoveNote(p));
}

pub(crate) fn on_rename_or_move(old_path: &str, new_path: &str, is_md: bool, is_dir: bool) {
    if !rag_index_file_exists() {
        return;
    }
    let old = old_path.replace('\\', "/");
    let new = new_path.replace('\\', "/");
    if is_dir {
        enqueue(QueuedOp::RemovePrefix(old));
        schedule_folder_reindex(&new);
        return;
    }
    if !is_md {
        return;
    }
    if let Ok(mut st) = queue_state().lock() {
        st.debounce_gen.remove(&old);
        st.debounce_gen.remove(&new);
    }
    enqueue(QueuedOp::MoveNote { from: old, to: new });
}

fn schedule_folder_reindex(relative_folder: &str) {
    let Ok(root) = vault_root() else {
        return;
    };
    let folder_path = root.join(relative_folder);
    if !folder_path.is_dir() {
        return;
    }
    let mut files = Vec::new();
    collect_markdown_files(&folder_path, &mut files);
    for file in files {
        let rel = file
            .strip_prefix(&root)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        if !rel.is_empty() {
            on_write_note(&rel);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn coalesce_merges_reindex_for_same_path() {
        let mut ops = VecDeque::new();
        coalesce_push(
            &mut ops,
            QueuedOp::ReindexNote("note.md".into()),
        );
        coalesce_push(
            &mut ops,
            QueuedOp::ReindexNote("note.md".into()),
        );
        coalesce_push(
            &mut ops,
            QueuedOp::ReindexNote("other.md".into()),
        );
        assert_eq!(ops.len(), 2);
        assert!(ops.iter().any(|o| o == &QueuedOp::ReindexNote("note.md".into())));
        assert!(ops.iter().any(|o| o == &QueuedOp::ReindexNote("other.md".into())));
    }

    #[test]
    fn coalesce_remove_cancels_pending_reindex() {
        let mut ops = VecDeque::new();
        coalesce_push(
            &mut ops,
            QueuedOp::ReindexNote("gone.md".into()),
        );
        coalesce_push(&mut ops, QueuedOp::RemoveNote("gone.md".into()));
        assert_eq!(ops.len(), 1);
        assert_eq!(ops[0], QueuedOp::RemoveNote("gone.md".into()));
    }

    #[test]
    fn coalesce_move_replaces_conflicting_ops() {
        let mut ops = VecDeque::new();
        coalesce_push(
            &mut ops,
            QueuedOp::ReindexNote("old.md".into()),
        );
        coalesce_push(
            &mut ops,
            QueuedOp::ReindexNote("new.md".into()),
        );
        coalesce_push(
            &mut ops,
            QueuedOp::MoveNote {
                from: "old.md".into(),
                to: "new.md".into(),
            },
        );
        assert_eq!(ops.len(), 1);
        assert!(
            matches!(&ops[0], QueuedOp::MoveNote { from, to } if from == "old.md" && to == "new.md")
        );
    }
}