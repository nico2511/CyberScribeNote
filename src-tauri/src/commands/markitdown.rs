//! Import de documents via Microsoft MarkItDown (Python).
//! https://github.com/microsoft/markitdown

use crate::commands::vault::{ensure_vault, resolve_path, sanitize_name};
use crate::fs_util::atomic_write;
use crate::voice_util::{find_python, hidden_command};
use serde::{Deserialize, Serialize};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Stdio};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

pub const MARKITDOWN_SUBPROCESS_TIMEOUT: Duration = Duration::from_secs(60);
pub const MAX_MARKITDOWN_OUTPUT_BYTES: usize = 10 * 1024 * 1024;

const SUPPORTED_EXTENSIONS: &[&str] = &[
    "pdf", "docx", "doc", "pptx", "ppt", "xlsx", "xls", "html", "htm", "epub", "csv",
    "json", "xml", "rtf", "odt", "msg", "eml", "zip",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkitdownStatus {
    pub python_found: bool,
    pub python_path: String,
    pub deps_ok: bool,
    pub script_path: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportDocumentsResult {
    pub created: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub warnings: Vec<String>,
}

fn tools_dir(app: Option<&AppHandle>) -> Result<PathBuf, String> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Some(app) = app {
        if let Ok(resource_dir) = app.path().resource_dir() {
            candidates.push(resource_dir.join("tools"));
            candidates.push(resource_dir.join("..").join("tools"));
        }
        if let Ok(exe) = app.path().executable_dir() {
            candidates.push(exe.join("tools"));
            candidates.push(exe.join("..").join("tools"));
        }
    }

    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    candidates.push(manifest.join("../tools"));
    candidates.push(manifest.join("../../tools"));

    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("tools"));
        candidates.push(cwd.join("../tools"));
    }

    for dir in candidates {
        let script = dir.join("markitdown_convert.py");
        if script.is_file() {
            return Ok(dir);
        }
    }

    Err(
        "tools/markitdown_convert.py introuvable. Vérifiez le dossier tools/ à la racine du projet."
            .into(),
    )
}

fn convert_script(app: Option<&AppHandle>) -> Result<PathBuf, String> {
    Ok(tools_dir(app)?.join("markitdown_convert.py"))
}

fn requirements_file(app: Option<&AppHandle>) -> Result<PathBuf, String> {
    let path = tools_dir(app)?.join("requirements-markitdown.txt");
    if !path.is_file() {
        return Err(format!(
            "requirements-markitdown.txt introuvable dans {}",
            path.parent()
                .map(|p| p.display().to_string())
                .unwrap_or_default()
        ));
    }
    Ok(path)
}

fn is_supported_extension(ext: &str) -> bool {
    SUPPORTED_EXTENSIONS
        .iter()
        .any(|e| e.eq_ignore_ascii_case(ext))
}

pub(crate) fn check_markitdown_output_bytes(len: usize) -> Result<(), String> {
    if len > MAX_MARKITDOWN_OUTPUT_BYTES {
        return Err(format!(
            "Résultat trop volumineux (> {} Mo).",
            MAX_MARKITDOWN_OUTPUT_BYTES / (1024 * 1024)
        ));
    }
    Ok(())
}

fn read_stream_limited<R: Read>(mut reader: R, max_bytes: usize) -> Result<Vec<u8>, String> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 8192];
    loop {
        let n = reader
            .read(&mut chunk)
            .map_err(|e| format!("Lecture de la sortie MarkItDown impossible : {e}"))?;
        if n == 0 {
            break;
        }
        if buf.len() + n > max_bytes {
            return Err(format!(
                "Résultat trop volumineux (> {} Mo).",
                max_bytes / (1024 * 1024)
            ));
        }
        buf.extend_from_slice(&chunk[..n]);
    }
    Ok(buf)
}

pub(crate) fn wait_child_with_timeout(
    child: &mut Child,
    timeout: Duration,
) -> Result<std::process::ExitStatus, String> {
    let start = Instant::now();
    let poll = Duration::from_millis(50);
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return Ok(status),
            Ok(None) => {
                if start.elapsed() > timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(format!(
                        "MarkItDown a dépassé le délai de {} secondes.",
                        timeout.as_secs()
                    ));
                }
                std::thread::sleep(poll);
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("Surveillance du processus MarkItDown : {e}"));
            }
        }
    }
}

fn collect_child_io(
    child: &mut Child,
    timeout: Duration,
    max_stdout: usize,
) -> Result<(Vec<u8>, Vec<u8>, std::process::ExitStatus), String> {
    let stdout_handle = child.stdout.take();
    let stderr_handle = child.stderr.take();

    let (stdout_tx, stdout_rx) = std::sync::mpsc::channel();
    let (stderr_tx, stderr_rx) = std::sync::mpsc::channel();

    if let Some(mut out) = stdout_handle {
        std::thread::spawn(move || {
            let result = read_stream_limited(&mut out, max_stdout);
            let _ = stdout_tx.send(result);
        });
    } else {
        let _ = stdout_tx.send(Ok(Vec::new()));
    }

    if let Some(mut err) = stderr_handle {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let result = err
                .read_to_end(&mut buf)
                .map(|_| buf)
                .map_err(|e| format!("Lecture stderr MarkItDown : {e}"));
            let _ = stderr_tx.send(result);
        });
    } else {
        let _ = stderr_tx.send(Ok(Vec::new()));
    }

    let status = wait_child_with_timeout(child, timeout)?;

    let stdout = stdout_rx
        .recv()
        .map_err(|_| "Lecture stdout MarkItDown interrompue".to_string())??;
    let stderr = stderr_rx
        .recv()
        .map_err(|_| "Lecture stderr MarkItDown interrompue".to_string())??;

    Ok((stdout, stderr, status))
}

/// Convertit un fichier local en Markdown via le script Python MarkItDown.
pub fn convert_file_to_markdown(app: Option<&AppHandle>, source: &Path) -> Result<String, String> {
    if !source.is_file() {
        return Err(format!("Fichier introuvable : {}", source.display()));
    }
    if !source.is_absolute() {
        return Err("Le chemin source doit être absolu.".into());
    }

    let python = find_python().ok_or_else(|| {
        "Python 3.10+ introuvable. Installez Python ou utilisez Réglages → Import documents."
            .to_string()
    })?;
    let script = convert_script(app)?;

    let mut cmd = hidden_command(&python);
    cmd.env("PYTHONIOENCODING", "utf-8")
        .env("PYTHONUTF8", "1")
        .arg(&script)
        .arg(source)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Impossible de lancer MarkItDown ({python}) : {e}"))?;

    let (stdout, stderr, status) =
        collect_child_io(&mut child, MARKITDOWN_SUBPROCESS_TIMEOUT, MAX_MARKITDOWN_OUTPUT_BYTES)?;

    if !status.success() {
        let err = String::from_utf8_lossy(&stderr).trim().to_string();
        if err.is_empty() {
            return Err(format!(
                "MarkItDown a échoué (code {}).",
                status.code().unwrap_or(-1)
            ));
        }
        return Err(err);
    }

    check_markitdown_output_bytes(stdout.len())?;

    let text = String::from_utf8(stdout)
        .map_err(|_| "La conversion a produit du texte non UTF-8.".to_string())?
        .replace("\r\n", "\n")
        .replace('\r', "\n");
    let text = text.trim().to_string();
    if text.is_empty() {
        let err = String::from_utf8_lossy(&stderr).trim().to_string();
        return Err(if err.is_empty() {
            "Conversion vide.".into()
        } else {
            err
        });
    }
    Ok(text)
}

pub(crate) fn finalize_import_documents_outcome(
    created: Vec<String>,
    errors: Vec<String>,
) -> Result<ImportDocumentsResult, String> {
    if created.is_empty() {
        let detail = if errors.is_empty() {
            "Aucun document importé.".into()
        } else {
            format!("Aucun document importé.\n{}", errors.join("\n"))
        };
        return Err(detail);
    }
    Ok(ImportDocumentsResult {
        created,
        warnings: errors,
    })
}

fn markitdown_status_sync(app: &AppHandle) -> Result<MarkitdownStatus, String> {
    let script = convert_script(Some(app))
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();

    let Some(python) = find_python() else {
        return Ok(MarkitdownStatus {
            python_found: false,
            python_path: String::new(),
            deps_ok: false,
            script_path: script,
            error: Some(
                "Python introuvable. Installez Python 3.10+ pour importer PDF / Office → Markdown."
                    .into(),
            ),
        });
    };

    if script.is_empty() {
        return Ok(MarkitdownStatus {
            python_found: true,
            python_path: python,
            deps_ok: false,
            script_path: String::new(),
            error: Some("Script markitdown_convert.py introuvable.".into()),
        });
    }

    let mut cmd = hidden_command(&python);
    let check = cmd
        .arg("-c")
        .arg("import markitdown; print('ok')")
        .output();

    match check {
        Ok(output) if output.status.success() => Ok(MarkitdownStatus {
            python_found: true,
            python_path: python,
            deps_ok: true,
            script_path: script,
            error: None,
        }),
        Ok(output) => Ok(MarkitdownStatus {
            python_found: true,
            python_path: python,
            deps_ok: false,
            script_path: script,
            error: Some(format!(
                "MarkItDown non installé. pip install -r tools/requirements-markitdown.txt\n{}",
                String::from_utf8_lossy(&output.stderr).trim()
            )),
        }),
        Err(e) => Ok(MarkitdownStatus {
            python_found: true,
            python_path: python,
            deps_ok: false,
            script_path: script,
            error: Some(e.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn markitdown_status(app: AppHandle) -> Result<MarkitdownStatus, String> {
    tauri::async_runtime::spawn_blocking(move || markitdown_status_sync(&app))
        .await
        .map_err(|e| format!("Diagnostic MarkItDown interrompu : {e}"))?
}

fn markitdown_install_deps_sync(app: &AppHandle) -> Result<String, String> {
    let python = find_python().ok_or("Python introuvable")?;
    let req = requirements_file(Some(app))?;

    let mut cmd = hidden_command(&python);
    let output = cmd
        .args(["-m", "pip", "install", "-r"])
        .arg(&req)
        .output()
        .map_err(|e| format!("pip échoué : {e}"))?;

    if output.status.success() {
        Ok("MarkItDown installé — vous pouvez importer PDF, Word, HTML…".into())
    } else {
        Err(format!(
            "Installation pip échouée :\n{}",
            String::from_utf8_lossy(&output.stderr)
        ))
    }
}

#[tauri::command]
pub async fn markitdown_install_deps(app: AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || markitdown_install_deps_sync(&app))
        .await
        .map_err(|e| format!("Installation MarkItDown interrompue : {e}"))?
}

fn import_documents_sync(
    app: &AppHandle,
    paths: Vec<String>,
    parent_path: String,
) -> Result<ImportDocumentsResult, String> {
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
    let mut errors: Vec<String> = Vec::new();

    for raw in paths {
        let source = PathBuf::from(raw.trim());
        if !source.is_file() {
            errors.push(format!("Ignoré (introuvable) : {}", source.display()));
            continue;
        }
        if !source.is_absolute() {
            errors.push(format!("Ignoré (chemin relatif) : {}", source.display()));
            continue;
        }
        let ext = source
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        if !is_supported_extension(&ext) {
            errors.push(format!(
                "Ignoré (extension .{ext} non supportée) : {}",
                source
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_default()
            ));
            continue;
        }

        let stem = source
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "Document".into());
        let safe = sanitize_name(&stem).unwrap_or_else(|_| "Document_importe".into());
        let mut file_name = format!("{safe}.md");
        let mut dest = parent.join(&file_name);
        let mut n = 2;
        while dest.exists() {
            file_name = format!("{safe}-{n}.md");
            dest = parent.join(&file_name);
            n += 1;
        }

        let body = match convert_file_to_markdown(Some(app), &source) {
            Ok(b) => b,
            Err(e) => {
                errors.push(format!(
                    "{} : {e}",
                    source
                        .file_name()
                        .map(|n| n.to_string_lossy().to_string())
                        .unwrap_or_else(|| source.display().to_string())
                ));
                continue;
            }
        };

        let title = safe.replace('_', " ");
        let source_name = source
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default()
            .replace('"', "'");
        let content = if body.trim_start().starts_with("---") {
            body
        } else {
            format!(
                "---\ntitle: {title}\ntags: [import, markitdown]\nsource: {source_name}\ncreated: {}\n---\n\n# {title}\n\n{body}\n",
                chrono::Local::now().format("%Y-%m-%d"),
            )
        };

        if content.len() > MAX_MARKITDOWN_OUTPUT_BYTES + 2048 {
            errors.push(format!("{file_name} : résultat trop volumineux"));
            continue;
        }

        atomic_write(&dest, content.as_bytes())?;
        let relative = dest
            .strip_prefix(&root)
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .replace('\\', "/");
        created.push(relative);
    }

    finalize_import_documents_outcome(created, errors)
}

#[tauri::command]
pub async fn import_documents(
    app: AppHandle,
    paths: Vec<String>,
    parent_path: String,
) -> Result<ImportDocumentsResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        import_documents_sync(&app, paths, parent_path)
    })
    .await
    .map_err(|e| format!("Import MarkItDown interrompu : {e}"))?
}

#[cfg(test)]
mod tests {
    use super::{
        check_markitdown_output_bytes, finalize_import_documents_outcome, is_supported_extension,
        wait_child_with_timeout, MAX_MARKITDOWN_OUTPUT_BYTES,
        MARKITDOWN_SUBPROCESS_TIMEOUT,
    };
    use std::process::{Command, Stdio};
    use std::time::Duration;

    #[test]
    fn supports_common_office_and_web() {
        assert!(is_supported_extension("pdf"));
        assert!(is_supported_extension("DOCX"));
        assert!(is_supported_extension("html"));
        assert!(!is_supported_extension("exe"));
        assert!(!is_supported_extension("md"));
    }

    #[test]
    fn output_limit_rejects_oversized_stdout() {
        let err = check_markitdown_output_bytes(MAX_MARKITDOWN_OUTPUT_BYTES + 1).unwrap_err();
        assert!(err.contains("volumineux"));
        assert!(check_markitdown_output_bytes(MAX_MARKITDOWN_OUTPUT_BYTES).is_ok());
    }

    #[test]
    fn partial_import_errors_surface_when_some_files_succeed() {
        let outcome = finalize_import_documents_outcome(
            vec!["notes/doc.md".into()],
            vec!["autre.pdf : conversion impossible".into()],
        )
        .expect("import partiel");
        assert_eq!(outcome.created, vec!["notes/doc.md"]);
        assert_eq!(outcome.warnings.len(), 1);
        assert!(outcome.warnings[0].contains("autre.pdf"));
    }

    #[test]
    fn partial_import_returns_err_when_nothing_created() {
        let err = finalize_import_documents_outcome(
            vec![],
            vec!["manquant.pdf : introuvable".into()],
        )
        .unwrap_err();
        assert!(err.contains("Aucun document importé"));
        assert!(err.contains("manquant.pdf"));
    }

    #[test]
    fn subprocess_timeout_terminates_slow_command() {
        #[cfg(unix)]
        {
            let mut cmd = Command::new("sleep");
            cmd.arg("30")
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            let mut child = cmd.spawn().expect("sleep");
            let err = wait_child_with_timeout(&mut child, Duration::from_millis(250)).unwrap_err();
            assert!(
                err.contains("délai") || err.contains("MarkItDown"),
                "message timeout explicite : {err}"
            );
        }
        #[cfg(not(unix))]
        {
            assert_eq!(MARKITDOWN_SUBPROCESS_TIMEOUT.as_secs(), 60);
        }
    }
}