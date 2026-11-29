use crate::fs_util::atomic_write;
use crate::note_disk::{assert_disk_unchanged, note_file_content_hash, note_file_mtime_ms};
pub use crate::vault_history::NoteHistoryEntry;
use crate::vault_history::{
    list_note_history_entries, migrate_folder_histories, migrate_note_history, push_note_snapshot,
    read_note_version_content,
};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::Manager;

const MAX_IMPORT_IMAGE_BYTES: usize = 15 * 1024 * 1024;
const MAX_IMPORT_TEXT_BYTES: usize = 5 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<VaultEntry>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub path: String,
    pub title: String,
    pub snippet: String,
}

pub fn vault_root() -> Result<PathBuf, String> {
    let cfg = crate::commands::config::load_config();
    if let Some(custom) = cfg.vault_path.as_deref() {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            let path = PathBuf::from(trimmed);
            if path.is_absolute() {
                return Ok(path);
            }
            return Err("Le chemin du vault doit être absolu.".into());
        }
    }
    let base = dirs::document_dir().ok_or("Impossible de trouver le dossier Documents")?;
    Ok(base.join("CyberScribeNote").join("vault"))
}

pub use crate::vault_path::is_safe_vault_relative;

pub(crate) fn resolve_path(relative: &str) -> Result<PathBuf, String> {
    if !is_safe_vault_relative(relative) {
        return Err("Accès refusé : chemin hors du vault".into());
    }

    let root = vault_root()?;
    let candidate = root.join(relative);
    let normalized = candidate
        .canonicalize()
        .or_else(|_| {
            if candidate.exists() {
                Ok(candidate.clone())
            } else {
                candidate
                    .parent()
                    .map(|p| p.to_path_buf())
                    .ok_or_else(|| format!("Chemin parent introuvable pour {}", relative))
            }
        })
        .map_err(|e| e.to_string())?;

    let root_canon = root.canonicalize().unwrap_or(root);
    if !normalized.starts_with(&root_canon) && normalized != root_canon {
        return Err("Accès refusé : chemin hors du vault".into());
    }
    Ok(candidate)
}

pub(crate) fn ensure_vault() -> Result<PathBuf, String> {
    let root = vault_root()?;
    fs::create_dir_all(root.join("media")).map_err(|e| e.to_string())?;
    fs::create_dir_all(root.join("assets")).map_err(|e| e.to_string())?;
    // Pas de note Bienvenue forcée — splash UI au premier lancement.
    Ok(root)
}

/// Autorise le vault courant dans le protocole asset (vault custom hors Documents).
pub fn register_vault_asset_scope(app: &tauri::AppHandle) -> Result<(), String> {
    let root = ensure_vault()?;
    app.asset_protocol_scope()
        .allow_directory(&root, true)
        .map_err(|e| format!("Impossible d'autoriser le vault dans le protocole asset : {e}"))
}

fn is_hidden_media_dir(name: &str, path: &Path, parent: &Path, root: &Path) -> bool {
    if name == ".history" {
        return true;
    }
    if name == "_media" && path.is_dir() {
        return true;
    }
    path.is_dir() && parent == root && (name == "assets" || name == "media")
}

const IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "bmp"];

fn require_md_extension(relative: &str) -> Result<(), String> {
    let norm = relative.replace('\\', "/");
    if !norm.to_lowercase().ends_with(".md") {
        return Err("Seuls les fichiers .md sont autorisés.".into());
    }
    Ok(())
}

fn validate_image_magic(bytes: &[u8], ext: &str) -> Result<(), String> {
    let ok = match ext {
        "png" => {
            bytes.len() >= 8 && bytes[0..8] == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
        }
        "jpg" | "jpeg" => bytes.len() >= 3 && bytes[0..3] == [0xFF, 0xD8, 0xFF],
        "gif" => bytes.len() >= 6 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a"),
        "webp" => bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP",
        "bmp" => bytes.len() >= 2 && &bytes[0..2] == b"BM",
        _ => false,
    };
    if ok {
        Ok(())
    } else {
        Err("Contenu d'image invalide (signature fichier)".into())
    }
}

fn validate_export_destination(destination: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(destination.trim());
    if !path.is_absolute() {
        return Err("La destination d'export doit être un chemin absolu.".into());
    }
    if path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("md"))
        != Some(true)
    {
        return Err("L'export doit être un fichier .md.".into());
    }
    let parent = path.parent().ok_or("Destination d'export invalide.")?;
    if !parent.is_dir() {
        return Err("Le dossier de destination n'existe pas.".into());
    }
    Ok(path)
}

fn normalize_image_ext(source: &Path, fallback: &str) -> Result<String, String> {
    let ext = source
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or(fallback)
        .to_lowercase();
    if !IMAGE_EXTENSIONS.contains(&ext.as_str()) {
        return Err("Format d'image non supporté".into());
    }
    Ok(ext)
}

fn unique_image_name_in_dir(dest_dir: &Path, ext: &str) -> String {
    let stamp = chrono::Local::now().format("%Y%m%d_%H%M%S_%3f");
    let stem = format!("img_{stamp}");
    let mut file_name = format!("{stem}.{ext}");
    let mut n = 2u32;
    while dest_dir.join(&file_name).exists() {
        file_name = format!("{stem}-{n}.{ext}");
        n += 1;
    }
    file_name
}

fn media_destination(
    root: &Path,
    note_path: Option<&str>,
    use_global_media: bool,
) -> Result<(PathBuf, String), String> {
    if use_global_media || note_path.is_none() {
        let media = root.join("media");
        fs::create_dir_all(&media).map_err(|e| e.to_string())?;
        return Ok((media, "media".into()));
    }

    let note = resolve_path(note_path.unwrap())?;
    let parent = note
        .parent()
        .ok_or("Impossible de déterminer le dossier de la note")?;
    let media = parent.join("_media");
    fs::create_dir_all(&media).map_err(|e| e.to_string())?;

    let rel_parent = parent
        .strip_prefix(root)
        .map_err(|e| e.to_string())?
        .to_string_lossy()
        .replace('\\', "/");

    let prefix = if rel_parent.is_empty() {
        "_media".to_string()
    } else {
        format!("{rel_parent}/_media")
    };

    Ok((media, prefix))
}

fn store_imported_bytes(
    root: &Path,
    bytes: &[u8],
    ext: &str,
    note_path: Option<&str>,
    use_global_media: bool,
) -> Result<String, String> {
    let (dest_dir, rel_prefix) = media_destination(root, note_path, use_global_media)?;
    let filename = unique_image_name_in_dir(&dest_dir, ext);
    let dest = dest_dir.join(&filename);
    atomic_write(&dest, bytes)?;

    if rel_prefix == "_media" {
        Ok(format!("_media/{filename}"))
    } else if rel_prefix == "media" {
        Ok(format!("media/{filename}"))
    } else {
        Ok(format!("{rel_prefix}/{filename}"))
    }
}

fn read_dir_recursive(dir: &Path, root: &Path) -> Result<Vec<VaultEntry>, String> {
    let mut entries: Vec<VaultEntry> = Vec::new();

    let read_dir = fs::read_dir(dir).map_err(|e| e.to_string())?;
    for entry in read_dir.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();

        if is_hidden_media_dir(&name, &path, dir, root) {
            continue;
        }

        let relative = path
            .strip_prefix(root)
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .replace('\\', "/");

        if path.is_dir() {
            let children = read_dir_recursive(&path, root)?;
            entries.push(VaultEntry {
                name,
                path: relative,
                is_dir: true,
                children: Some(children),
            });
        } else if path.extension().and_then(|e| e.to_str()) == Some("md") {
            entries.push(VaultEntry {
                name,
                path: relative,
                is_dir: false,
                children: None,
            });
        }
    }

    entries.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });

    Ok(entries)
}

pub(crate) fn sanitize_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Le nom ne peut pas être vide".into());
    }
    if trimmed.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) {
        return Err("Le nom contient des caractères invalides".into());
    }
    Ok(trimmed.to_string())
}

#[tauri::command]
pub fn init_vault(app: tauri::AppHandle) -> Result<String, String> {
    let root = ensure_vault()?;
    register_vault_asset_scope(&app)?;
    Ok(root.to_string_lossy().to_string())
}

#[tauri::command]
pub fn default_vault_path() -> Result<String, String> {
    let base = dirs::document_dir().ok_or("Impossible de trouver le dossier Documents")?;
    Ok(base
        .join("CyberScribeNote")
        .join("vault")
        .to_string_lossy()
        .to_string())
}

/// Change le dossier vault (absolu). Crée le dossier s'il n'existe pas.
#[tauri::command]
pub fn set_vault_path(app: tauri::AppHandle, path: Option<String>) -> Result<String, String> {
    let mut cfg = crate::commands::config::load_config();
    match path {
        None => {
            cfg.vault_path = None;
        }
        Some(p) => {
            let trimmed = p.trim().to_string();
            if trimmed.is_empty() {
                cfg.vault_path = None;
            } else {
                let pb = PathBuf::from(&trimmed);
                if !pb.is_absolute() {
                    return Err("Le chemin du vault doit être absolu.".into());
                }
                fs::create_dir_all(&pb)
                    .map_err(|e| format!("Impossible de créer le dossier : {e}"))?;
                // Vérifie qu'on peut écrire
                let probe = pb.join(".cyberscribe-write-test");
                fs::write(&probe, b"ok")
                    .map_err(|e| format!("Dossier non accessible en écriture : {e}"))?;
                let _ = fs::remove_file(&probe);
                cfg.vault_path = Some(trimmed);
            }
        }
    }
    crate::commands::config::save_app_config(cfg)?;
    let root = ensure_vault()?;
    register_vault_asset_scope(&app)?;
    Ok(root.to_string_lossy().to_string())
}

fn list_vault_sync() -> Result<Vec<VaultEntry>, String> {
    let root = ensure_vault()?;
    read_dir_recursive(&root, &root)
}

#[tauri::command]
pub async fn list_vault() -> Result<Vec<VaultEntry>, String> {
    tauri::async_runtime::spawn_blocking(list_vault_sync)
        .await
        .map_err(|e| format!("Liste du vault interrompue : {e}"))?
}

#[tauri::command]
pub fn read_note(relative_path: String) -> Result<String, String> {
    require_md_extension(&relative_path)?;
    let path = resolve_path(&relative_path)?;
    if !path.is_file() {
        return Err("Ce n'est pas un fichier".into());
    }
    fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteDiskFingerprint {
    pub content_hash: String,
    pub mtime_ms: u64,
}

#[tauri::command]
pub fn get_note_fingerprint(relative_path: String) -> Result<NoteDiskFingerprint, String> {
    require_md_extension(&relative_path)?;
    let path = resolve_path(&relative_path)?;
    if !path.is_file() {
        return Err("Ce n'est pas un fichier".into());
    }
    Ok(NoteDiskFingerprint {
        content_hash: note_file_content_hash(&path)?,
        mtime_ms: note_file_mtime_ms(&path)?,
    })
}

#[tauri::command]
pub fn write_note(
    relative_path: String,
    content: String,
    expected_content_hash: Option<String>,
    force: Option<bool>,
) -> Result<(), String> {
    require_md_extension(&relative_path)?;
    let root = ensure_vault()?;
    let path = resolve_path(&relative_path)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    assert_disk_unchanged(
        &path,
        expected_content_hash.as_deref(),
        force.unwrap_or(false),
    )?;

    let cfg = crate::commands::config::load_config();
    if cfg.note_history_enabled && path.is_file() {
        if let Ok(prev) = fs::read_to_string(&path) {
            if prev != content {
                let _ =
                    push_note_snapshot(&root, &relative_path, &prev, cfg.note_history_max, false);
            }
        }
    }

    atomic_write(&path, content.as_bytes())?;
    crate::commands::rag_incremental::on_write_note(&relative_path);
    Ok(())
}

#[tauri::command]
pub fn list_note_history(relative_path: String) -> Result<Vec<NoteHistoryEntry>, String> {
    let root = ensure_vault()?;
    list_note_history_entries(&root, &relative_path)
}

#[tauri::command]
pub fn read_note_version(relative_path: String, version_id: String) -> Result<String, String> {
    let root = ensure_vault()?;
    read_note_version_content(&root, &relative_path, &version_id)
}

#[tauri::command]
pub fn restore_note_version(relative_path: String, version_id: String) -> Result<String, String> {
    require_md_extension(&relative_path)?;
    let root = ensure_vault()?;
    let cfg = crate::commands::config::load_config();
    let version = read_note_version_content(&root, &relative_path, &version_id)?;
    let path = resolve_path(&relative_path)?;
    if cfg.note_history_enabled && path.is_file() {
        if let Ok(prev) = fs::read_to_string(&path) {
            let _ = push_note_snapshot(&root, &relative_path, &prev, cfg.note_history_max, true);
        }
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    atomic_write(&path, version.as_bytes())?;
    Ok(version)
}

fn collect_txt_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(rd) = fs::read_dir(dir) else {
        return;
    };
    for entry in rd.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name == ".history" || name == "media" || name == "assets" || name == "_media" {
            continue;
        }
        if path.is_dir() {
            collect_txt_files(&path, out);
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        if ext == "txt" || ext == "text" {
            out.push(path);
        }
    }
}

fn txt_body_to_markdown(stem: &str, body: &str) -> String {
    let body = body.replace("\r\n", "\n").replace('\r', "\n");
    if body.trim_start().starts_with("---") {
        return body;
    }
    let title = stem.replace('_', " ");
    format!(
        "---\ntitle: {title}\ntags: [import, txt]\ncreated: {}\n---\n\n# {title}\n\n{body}",
        chrono::Local::now().format("%Y-%m-%d"),
    )
}

/// Parcourt le vault : chaque .txt/.text sans .md jumeau → note .md (copie, sans supprimer le .txt).
/// Si un .md jumeau existe déjà, il n'est pas écrasé et le .txt est conservé.
#[tauri::command]
pub async fn sync_txt_notes() -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let root = ensure_vault()?;
        sync_txt_notes_in_dir(&root)
    })
    .await
    .map_err(|e| format!("Synchronisation TXT interrompue : {e}"))?
}

#[tauri::command]
pub fn create_note(parent_path: String, name: String) -> Result<String, String> {
    let root = ensure_vault()?;
    let safe_name = sanitize_name(&name)?;
    let file_name = if safe_name.ends_with(".md") {
        safe_name.clone()
    } else {
        format!("{safe_name}.md")
    };

    let parent = if parent_path.is_empty() {
        root.clone()
    } else {
        resolve_path(&parent_path)?
    };

    let path = parent.join(&file_name);
    if path.exists() {
        return Err("Une note avec ce nom existe déjà".into());
    }

    let relative = path
        .strip_prefix(&root)
        .map_err(|e| e.to_string())?
        .to_string_lossy()
        .replace('\\', "/");

    let content = format!(
        "---\ntitle: {}\ncreated: {}\n---\n\n# {}\n\n",
        safe_name.trim_end_matches(".md"),
        chrono::Local::now().format("%Y-%m-%d"),
        safe_name.trim_end_matches(".md")
    );

    atomic_write(&path, content.as_bytes())?;
    Ok(relative)
}

/// Importe des fichiers .txt (ex. export Nextcloud) vers des notes .md du vault.
fn import_text_files_sync(paths: Vec<String>, parent_path: String) -> Result<Vec<String>, String> {
    let root = ensure_vault()?;
    let parent = if parent_path.trim().is_empty() {
        root.clone()
    } else {
        let p = resolve_path(parent_path.trim())?;
        if !p.is_dir() {
            return Err("La destination doit être un dossier".into());
        }
        p
    };

    let mut created = Vec::new();
    for raw in paths {
        let source = PathBuf::from(raw.trim());
        if !source.is_file() {
            continue;
        }
        let ext = source
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        if ext != "txt" && ext != "text" && ext != "md" {
            continue;
        }

        let stem = source
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "Note importée".into());
        let safe = sanitize_name(&stem).unwrap_or_else(|_| "Note_importee".into());
        let mut file_name = format!("{safe}.md");
        let mut dest = parent.join(&file_name);
        let mut n = 2;
        while dest.exists() {
            file_name = format!("{safe}-{n}.md");
            dest = parent.join(&file_name);
            n += 1;
        }

        let body = fs::read_to_string(&source).map_err(|e| e.to_string())?;
        if body.len() > MAX_IMPORT_TEXT_BYTES {
            continue;
        }
        let body = body.replace("\r\n", "\n").replace('\r', "\n");
        let title = safe.replace('_', " ");
        let content = if body.trim_start().starts_with("---") {
            body
        } else {
            format!(
                "---\ntitle: {title}\ntags: [import]\ncreated: {}\n---\n\n# {title}\n\n{body}",
                chrono::Local::now().format("%Y-%m-%d"),
            )
        };

        atomic_write(&dest, content.as_bytes())?;
        let relative = dest
            .strip_prefix(&root)
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .replace('\\', "/");
        created.push(relative);
    }

    if created.is_empty() {
        return Err("Aucun fichier .txt / .md importé.".into());
    }
    Ok(created)
}

#[tauri::command]
pub async fn import_text_files(
    paths: Vec<String>,
    parent_path: String,
) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || import_text_files_sync(paths, parent_path))
        .await
        .map_err(|e| format!("Import texte interrompu : {e}"))?
}

#[tauri::command]
pub fn create_folder(parent_path: String, name: String) -> Result<String, String> {
    let root = ensure_vault()?;
    let safe_name = sanitize_name(&name)?;

    let parent = if parent_path.is_empty() {
        root.clone()
    } else {
        resolve_path(&parent_path)?
    };

    let path = parent.join(&safe_name);
    if path.exists() {
        return Err("Un dossier avec ce nom existe déjà".into());
    }

    fs::create_dir_all(&path).map_err(|e| e.to_string())?;

    Ok(path
        .strip_prefix(&root)
        .map_err(|e| e.to_string())?
        .to_string_lossy()
        .replace('\\', "/"))
}

pub(crate) type TrashDeleter = fn(&Path) -> Result<(), String>;

pub(crate) fn default_trash_deleter(path: &Path) -> Result<(), String> {
    trash::delete(path).map_err(|e| format!("Envoi à la corbeille impossible : {e}"))
}

/// Supprime une note `.md` : jumeaux txt retirés, note vers la corbeille, historique conservé.
pub(crate) fn delete_vault_md_note(
    _root: &Path,
    note_path: &Path,
    _relative_path: &str,
    trash_deleter: TrashDeleter,
) -> Result<(), String> {
    for ext in ["txt", "text"] {
        let sibling = note_path.with_extension(ext);
        if sibling.is_file() {
            let _ = fs::remove_file(&sibling);
        }
    }
    trash_deleter(note_path)
}

/// Renomme une note `.md` et migre son historique si le renommage réussit.
pub(crate) fn rename_vault_md_note(
    root: &Path,
    source: &Path,
    dest: &Path,
    old_relative: &str,
    new_relative: &str,
) -> Result<(), String> {
    fs::rename(source, dest).map_err(|e| format!("Renommage impossible : {e}"))?;
    migrate_note_history(root, old_relative, new_relative)?;
    for ext in ["txt", "text"] {
        let sibling = source.with_extension(ext);
        if sibling.is_file() {
            let new_sibling = dest.with_extension(ext);
            let _ = fs::rename(&sibling, &new_sibling);
        }
    }
    Ok(())
}

#[tauri::command]
pub fn delete_item(relative_path: String) -> Result<(), String> {
    let path = resolve_path(&relative_path)?;
    if path.is_dir() {
        // Uniquement dossiers vides (pas de sous-éléments).
        let mut entries = fs::read_dir(&path).map_err(|e| e.to_string())?;
        if entries.next().is_some() {
            return Err(
                "Le dossier n'est pas vide — déplacez ou supprimez son contenu d'abord.".into(),
            );
        }
        fs::remove_dir(&path).map_err(|e| e.to_string())?;
        crate::commands::rag_incremental::on_delete_item(&relative_path, true);
        return Ok(());
    }

    let is_md = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("md"))
        .unwrap_or(false);
    if is_md {
        let root = ensure_vault()?;
        delete_vault_md_note(&root, &path, &relative_path, default_trash_deleter)?;
        crate::commands::rag_incremental::on_delete_item(&relative_path, false);
        return Ok(());
    }

    fs::remove_file(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn move_vault_item(
    relative_path: String,
    destination_parent: String,
) -> Result<String, String> {
    let root = ensure_vault()?;
    let source = resolve_path(&relative_path)?;

    if !source.exists() {
        return Err("Élément introuvable".into());
    }

    let dest_parent = if destination_parent.trim().is_empty() {
        root.clone()
    } else {
        let parent = resolve_path(destination_parent.trim())?;
        if !parent.is_dir() {
            return Err("La destination doit être un dossier".into());
        }
        parent
    };

    let source_parent = source
        .parent()
        .ok_or("Impossible de déterminer le dossier source")?;
    if source_parent == dest_parent {
        return Ok(relative_path.replace('\\', "/"));
    }

    if source.is_dir() {
        let source_canon = source.canonicalize().unwrap_or_else(|_| source.clone());
        let dest_canon = dest_parent
            .canonicalize()
            .unwrap_or_else(|_| dest_parent.clone());
        if dest_canon.starts_with(&source_canon) {
            return Err(
                "Impossible de déplacer un dossier dans lui-même ou un sous-dossier".into(),
            );
        }
    }

    let file_name = source
        .file_name()
        .ok_or("Nom d'élément invalide")?
        .to_string_lossy()
        .to_string();
    let dest = dest_parent.join(&file_name);

    if dest.exists() {
        return Err(format!("« {file_name} » existe déjà dans ce dossier"));
    }

    let was_file = source.is_file();
    let was_dir = source.is_dir();
    let is_md = was_file
        && source
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("md"))
            .unwrap_or(false);

    // Déplacer les jumeaux .txt/.text AVANT le rename du .md (chemins source encore valides).
    let mut pending_siblings: Vec<(PathBuf, PathBuf)> = Vec::new();
    if is_md {
        for ext in ["txt", "text"] {
            let sibling = source.with_extension(ext);
            if sibling.is_file() {
                pending_siblings.push((sibling, dest.with_extension(ext)));
            }
        }
    }

    fs::rename(&source, &dest).map_err(|e| format!("Déplacement impossible : {e}"))?;

    for (from, to) in pending_siblings {
        if to.exists() {
            let _ = fs::remove_file(&from);
        } else {
            let _ = fs::rename(&from, &to);
        }
    }

    let new_relative = dest
        .strip_prefix(&root)
        .map_err(|e| e.to_string())?
        .to_string_lossy()
        .replace('\\', "/");

    if was_file && is_md {
        migrate_note_history(&root, &relative_path, &new_relative)?;
    } else if was_dir {
        migrate_folder_histories(&root, &relative_path, &new_relative)?;
    }

    crate::commands::rag_incremental::on_rename_or_move(
        &relative_path,
        &new_relative,
        is_md,
        was_dir,
    );

    Ok(new_relative)
}

#[tauri::command]
pub fn rename_note(relative_path: String, new_name: String) -> Result<String, String> {
    require_md_extension(&relative_path)?;
    let root = ensure_vault()?;
    let source = resolve_path(&relative_path)?;
    if !source.is_file() {
        return Err("Ce n'est pas un fichier".into());
    }

    let safe_name = sanitize_name(&new_name)?;
    let file_name = if safe_name.ends_with(".md") {
        safe_name
    } else {
        format!("{safe_name}.md")
    };

    let parent = source
        .parent()
        .ok_or("Impossible de déterminer le dossier parent")?;
    let dest = parent.join(&file_name);
    if dest.exists() {
        return Err("Une note avec ce nom existe déjà".into());
    }

    let new_relative = dest
        .strip_prefix(&root)
        .map_err(|e| e.to_string())?
        .to_string_lossy()
        .replace('\\', "/");

    rename_vault_md_note(&root, &source, &dest, &relative_path, &new_relative)?;

    crate::commands::rag_incremental::on_rename_or_move(&relative_path, &new_relative, true, false);

    Ok(new_relative)
}

#[tauri::command]
pub async fn export_note(relative_path: String, destination: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        require_md_extension(&relative_path)?;
        let source = resolve_path(&relative_path)?;
        let dest = validate_export_destination(&destination)?;
        fs::copy(&source, &dest).map_err(|e| e.to_string())?;
        Ok(())
    })
    .await
    .map_err(|e| format!("Export interrompu : {e}"))?
}

fn import_image_sync(
    source_path: String,
    note_path: Option<String>,
    use_global_media: Option<bool>,
) -> Result<String, String> {
    let root = ensure_vault()?;
    let source = PathBuf::from(source_path.trim());
    if !source.is_absolute() {
        return Err("Le chemin source doit être absolu.".into());
    }
    if !source.is_file() {
        return Err("Fichier source introuvable".into());
    }

    let ext = normalize_image_ext(&source, "png")?;
    let bytes = fs::read(&source).map_err(|e| e.to_string())?;
    if bytes.len() > MAX_IMPORT_IMAGE_BYTES {
        return Err("Image trop volumineuse (max 15 Mo).".into());
    }
    validate_image_magic(&bytes, &ext)?;
    store_imported_bytes(
        &root,
        &bytes,
        &ext,
        note_path.as_deref(),
        use_global_media.unwrap_or(false),
    )
}

#[tauri::command]
pub async fn import_image(
    source_path: String,
    note_path: Option<String>,
    use_global_media: Option<bool>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        import_image_sync(source_path, note_path, use_global_media)
    })
    .await
    .map_err(|e| format!("Import image interrompu : {e}"))?
}

#[tauri::command]
pub fn import_image_bytes(
    data_base64: String,
    extension: Option<String>,
    note_path: Option<String>,
    use_global_media: Option<bool>,
) -> Result<String, String> {
    let root = ensure_vault()?;
    let bytes = STANDARD
        .decode(data_base64.trim())
        .map_err(|e| format!("Image invalide : {e}"))?;
    if bytes.is_empty() {
        return Err("Image vide".into());
    }
    if bytes.len() > MAX_IMPORT_IMAGE_BYTES {
        return Err("Image trop volumineuse (max 15 Mo).".into());
    }

    let ext = extension
        .map(|e| e.trim().trim_start_matches('.').to_lowercase())
        .filter(|e| !e.is_empty())
        .unwrap_or_else(|| "png".to_string());

    if !IMAGE_EXTENSIONS.contains(&ext.as_str()) {
        return Err("Format d'image non supporté".into());
    }
    validate_image_magic(&bytes, &ext)?;

    store_imported_bytes(
        &root,
        &bytes,
        &ext,
        note_path.as_deref(),
        use_global_media.unwrap_or(false),
    )
}

fn extract_title(content: &str, fallback: &str) -> String {
    if let Some(rest) = content.strip_prefix("---") {
        if let Some(end) = rest.find("---") {
            let frontmatter = &rest[..end];
            for line in frontmatter.lines() {
                if let Some(title) = line.strip_prefix("title:") {
                    return title.trim().trim_matches('"').to_string();
                }
            }
        }
    }
    for line in content.lines() {
        if let Some(h1) = line.strip_prefix("# ") {
            return h1.trim().to_string();
        }
    }
    fallback.to_string()
}

fn search_in_dir(dir: &Path, root: &Path, query: &str, results: &mut Vec<SearchResult>) {
    let Ok(read_dir) = fs::read_dir(dir) else {
        return;
    };

    let query_lower = query.to_lowercase();

    for entry in read_dir.flatten() {
        let path = entry.path();
        if path.is_dir() {
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if is_hidden_media_dir(name, &path, dir, root) {
                continue;
            }
            search_in_dir(&path, root, query, results);
        } else if path.extension().and_then(|e| e.to_str()) == Some("md") {
            let Ok(content) = fs::read_to_string(&path) else {
                continue;
            };

            let relative = path
                .strip_prefix(root)
                .map(|p| p.to_string_lossy().replace('\\', "/"))
                .unwrap_or_default();

            let name = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_string();

            let title = extract_title(&content, &name);
            let content_lower = content.to_lowercase();

            if name.to_lowercase().contains(&query_lower)
                || title.to_lowercase().contains(&query_lower)
                || content_lower.contains(&query_lower)
            {
                let snippet = content
                    .lines()
                    .find(|l| l.to_lowercase().contains(&query_lower))
                    .unwrap_or("")
                    .chars()
                    .take(120)
                    .collect();

                results.push(SearchResult {
                    path: relative,
                    title,
                    snippet,
                });
            }
        }
    }
}

#[tauri::command]
pub async fn search_vault(query: String) -> Result<Vec<SearchResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if query.trim().is_empty() {
            return Ok(vec![]);
        }

        let root = ensure_vault()?;
        let mut results = Vec::new();
        search_in_dir(&root, &root, query.trim(), &mut results);
        results.truncate(20);
        Ok(results)
    })
    .await
    .map_err(|e| format!("Recherche interrompue : {e}"))?
}

/// Logique de conversion TXT → MD testable sans vault système (répertoire passé en argument).
pub(crate) fn sync_txt_notes_in_dir(root: &Path) -> Result<Vec<String>, String> {
    let mut txts = Vec::new();
    collect_txt_files(root, &mut txts);
    let mut created = Vec::new();

    for txt in txts {
        let Some(stem) = txt.file_stem().map(|s| s.to_string_lossy().to_string()) else {
            continue;
        };
        let md = txt.with_extension("md");
        if !md.exists() {
            let body = fs::read_to_string(&txt).map_err(|e| e.to_string())?;
            let content = txt_body_to_markdown(&stem, &body);
            atomic_write(&md, content.as_bytes())?;
            let relative = md
                .strip_prefix(root)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            created.push(relative);
        }
    }
    Ok(created)
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;

    fn temp_vault_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "cyberscribe_txt_sync_{}_{}",
            label,
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("temp vault");
        dir
    }

    #[test]
    fn rejects_non_md_for_read_write() {
        assert!(super::require_md_extension("note.txt").is_err());
        assert!(super::require_md_extension("note.md").is_ok());
    }

    #[test]
    fn validates_png_magic_bytes() {
        let png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00];
        assert!(super::validate_image_magic(&png, "png").is_ok());
        assert!(super::validate_image_magic(&[0x00, 0x01], "png").is_err());
    }

    #[test]
    fn txt_sync_creates_md_and_keeps_txt() {
        let root = temp_vault_dir("creates_md");
        let txt = root.join("note_demo.txt");
        fs::write(&txt, "corps de test").unwrap();

        let created = super::sync_txt_notes_in_dir(&root).expect("sync");
        assert_eq!(created, vec!["note_demo.md"]);

        assert!(root.join("note_demo.md").is_file());
        assert!(
            txt.is_file(),
            "le fichier .txt source doit être conservé après conversion"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn txt_sync_does_not_overwrite_existing_md() {
        let root = temp_vault_dir("no_overwrite");
        let txt = root.join("existant.txt");
        let md = root.join("existant.md");
        fs::write(&txt, "nouveau contenu txt").unwrap();
        fs::write(&md, "---\ntitle: Existant\n---\n\n# Contenu original\n").unwrap();

        let created = super::sync_txt_notes_in_dir(&root).expect("sync");
        assert!(created.is_empty(), "aucun .md ne doit être recréé");

        let content = fs::read_to_string(&md).unwrap();
        assert!(
            content.contains("Contenu original"),
            "le .md existant ne doit pas être écrasé"
        );
        assert!(txt.is_file(), "le .txt doit être conservé");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn txt_sync_default_config_is_disabled() {
        let cfg = crate::commands::config::AppConfig::default();
        assert!(
            !cfg.txt_sync_enabled,
            "txt_sync_enabled doit être désactivé par défaut (opt-in)"
        );
    }

    /// Reproduit la collision : deux écritures avec le même nom d'image laissent un seul fichier.
    #[test]
    fn same_image_basename_overwrites_previous_file() {
        let dir = std::env::temp_dir().join(format!("csn_img_collision_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("mkdir temp");

        let colliding_name = format!("img_{}.png", chrono::Local::now().format("%Y%m%d_%H%M%S"));
        let path = dir.join(&colliding_name);
        crate::fs_util::atomic_write(&path, b"first-bytes").expect("write first");
        crate::fs_util::atomic_write(&path, b"second-bytes").expect("write second");

        let only = fs::read_dir(&dir).expect("read_dir").flatten().count();
        assert_eq!(only, 1, "une seule entrée après collision de nom");
        assert_eq!(
            fs::read(&path).expect("read"),
            b"second-bytes",
            "la seconde importation écrase la première"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn unique_image_filenames_include_subsecond_precision() {
        let dir = std::env::temp_dir().join(format!("csn_img_stamp_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("mkdir temp");

        let name = super::unique_image_name_in_dir(&dir, "jpg");
        let stamp = name
            .strip_prefix("img_")
            .and_then(|s| s.strip_suffix(".jpg"))
            .expect("format img_STAMP.ext");
        assert!(
            stamp.len() > 15,
            "horodatage avec millisecondes ou suffixe anti-collision"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn unique_image_name_in_dir_preserves_two_imports_in_same_second() {
        let dir = std::env::temp_dir().join(format!("csn_img_unique_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("mkdir temp");

        let name_a = super::unique_image_name_in_dir(&dir, "png");
        crate::fs_util::atomic_write(&dir.join(&name_a), b"img-a").expect("write a");
        let name_b = super::unique_image_name_in_dir(&dir, "png");
        crate::fs_util::atomic_write(&dir.join(&name_b), b"img-b").expect("write b");

        assert_ne!(name_a, name_b, "deux noms distincts");
        assert!(dir.join(&name_a).exists());
        assert!(dir.join(&name_b).exists());
        assert_eq!(fs::read(dir.join(&name_a)).expect("read a"), b"img-a");
        assert_eq!(fs::read(dir.join(&name_b)).expect("read b"), b"img-b");

        let _ = fs::remove_dir_all(&dir);
    }
}

#[cfg(test)]
mod vault_note_lifecycle_tests {
    use super::{delete_vault_md_note, rename_vault_md_note};
    use crate::vault_history::{history_key, push_note_snapshot, resolve_history_dir};
    use std::fs;
    use std::path::{Path, PathBuf};

    fn mock_trash_delete(path: &Path) -> Result<(), String> {
        fs::remove_file(path).map_err(|e| e.to_string())
    }

    fn temp_vault_dir() -> PathBuf {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("csn-vault-lifecycle-{stamp}"));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        root
    }

    fn cleanup(root: &Path) {
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn default_trash_deleter_removes_note_file() {
        let root = temp_vault_dir();
        let note = root.join("corbeille.md");
        fs::write(&note, "# probe\n").unwrap();
        super::default_trash_deleter(&note).expect("trash::delete sur cette VM");
        assert!(!note.exists());
        cleanup(&root);
    }

    #[test]
    fn delete_vault_md_note_preserves_history() {
        let root = temp_vault_dir();
        let rel = "note.md";
        let note = root.join(rel);
        fs::write(&note, "# Titre\n").unwrap();
        push_note_snapshot(&root, rel, "v1", 10, true).unwrap();
        assert!(resolve_history_dir(&root, rel).is_dir());

        delete_vault_md_note(&root, &note, rel, mock_trash_delete).unwrap();

        assert!(!note.exists());
        assert!(
            resolve_history_dir(&root, rel).is_dir(),
            "l'historique doit rester après suppression de la note"
        );
        cleanup(&root);
    }

    #[test]
    fn rename_vault_md_note_keeps_history_when_rename_fails() {
        let root = temp_vault_dir();
        let old_rel = "a.md";
        let new_rel = "dossier_inexistant/b.md";
        let source = root.join(old_rel);
        let dest = root.join(new_rel);
        fs::write(&source, "# A\n").unwrap();
        push_note_snapshot(&root, old_rel, "snap", 10, true).unwrap();
        let old_key = history_key(old_rel);

        let err = rename_vault_md_note(&root, &source, &dest, old_rel, new_rel);
        assert!(err.is_err());
        assert!(source.exists());
        assert!(
            root.join(".history").join(old_key).is_dir(),
            "l'historique doit rester à l'ancien emplacement si le renommage échoue"
        );
        cleanup(&root);
    }

    #[test]
    fn rename_vault_md_note_migrates_history_on_success() {
        let root = temp_vault_dir();
        let old_rel = "old.md";
        let new_rel = "new.md";
        let source = root.join(old_rel);
        let dest = root.join(new_rel);
        fs::write(&source, "# Old\n").unwrap();
        push_note_snapshot(&root, old_rel, "snap", 10, true).unwrap();
        let old_key = history_key(old_rel);
        let new_key = history_key(new_rel);

        rename_vault_md_note(&root, &source, &dest, old_rel, new_rel).unwrap();

        assert!(!source.exists());
        assert!(dest.exists());
        assert!(!root.join(".history").join(old_key).exists());
        assert!(root.join(".history").join(new_key).is_dir());
        cleanup(&root);
    }
}
