use sha2::{Digest, Sha256};
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

pub const CONFLICT_PREFIX: &str = "CONFLICT:";

pub fn note_file_content_hash(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    Ok(format!("{:x}", Sha256::digest(&bytes)))
}

pub fn note_file_mtime_ms(path: &Path) -> Result<u64, String> {
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
    let modified = meta.modified().map_err(|e| e.to_string())?;
    modified
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .map_err(|e| e.to_string())
}

/// Vérifie que le fichier n'a pas changé sur disque depuis le dernier chargement connu.
pub fn assert_disk_unchanged(
    path: &Path,
    expected_hash: Option<&str>,
    force: bool,
) -> Result<(), String> {
    if force || !path.is_file() {
        return Ok(());
    }
    let Some(expected) = expected_hash else {
        return Ok(());
    };
    let current = note_file_content_hash(path)?;
    if current != expected {
        return Err(format!(
            "{CONFLICT_PREFIX} Le fichier a été modifié sur le disque par un autre programme. Rechargez depuis le disque ou forcez l'enregistrement si vous êtes certain."
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{assert_disk_unchanged, note_file_content_hash};
    use std::fs;
    use std::path::PathBuf;

    fn temp_note(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("csn-note-disk-{name}-{}", std::process::id()));
        let _ = fs::remove_file(&p);
        p
    }

    #[test]
    fn conflict_when_disk_content_changed() {
        let path = temp_note("conflict");
        fs::write(&path, b"v1").unwrap();
        let hash = note_file_content_hash(&path).unwrap();
        fs::write(&path, b"v2").unwrap();
        let err = assert_disk_unchanged(&path, Some(&hash), false).unwrap_err();
        assert!(err.starts_with(super::CONFLICT_PREFIX));
        let _ = fs::remove_file(path);
    }

    #[test]
    fn write_allowed_when_hash_matches() {
        let path = temp_note("match");
        fs::write(&path, b"stable").unwrap();
        let hash = note_file_content_hash(&path).unwrap();
        assert!(assert_disk_unchanged(&path, Some(&hash), false).is_ok());
        let _ = fs::remove_file(path);
    }

    #[test]
    fn force_write_bypasses_conflict() {
        let path = temp_note("force");
        fs::write(&path, b"a").unwrap();
        let hash = note_file_content_hash(&path).unwrap();
        fs::write(&path, b"b").unwrap();
        assert!(assert_disk_unchanged(&path, Some(&hash), true).is_ok());
        let _ = fs::remove_file(path);
    }
}
