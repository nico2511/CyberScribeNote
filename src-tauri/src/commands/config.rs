use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

use crate::fs_util::atomic_write;
use crate::net_util::validate_ollama_host;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub ollama_host: String,
    pub selected_model: String,
    #[serde(default = "default_voice_hotkey")]
    pub voice_hotkey: String,
    #[serde(default = "default_whisper_language")]
    pub whisper_language: String,
    #[serde(default = "default_whisper_model")]
    pub whisper_model: String,
    #[serde(default = "default_whisper_device")]
    pub whisper_device: String,
    #[serde(default = "default_whisper_compute_type")]
    pub whisper_compute_type: String,
    #[serde(default = "default_whisper_profile")]
    pub whisper_profile: String,
    #[serde(default = "default_max_record_seconds")]
    pub max_record_seconds: u32,
    /// Chemin absolu du vault Markdown (vide = Documents/CyberScribeNote/vault).
    #[serde(default)]
    pub vault_path: Option<String>,
    /// Convertir automatiquement les .txt du vault en .md (copie, sans supprimer le .txt).
    #[serde(default = "default_false")]
    pub txt_sync_enabled: bool,
    /// Snapshots locaux à chaque sauvegarde.
    #[serde(default = "default_true")]
    pub note_history_enabled: bool,
    /// Nombre max de versions par note.
    #[serde(default = "default_history_max")]
    pub note_history_max: u32,
    /// Vérifier GitHub Releases au démarrage (après splash / assistant).
    #[serde(default = "default_true")]
    pub check_updates_on_startup: bool,
    /// RFC3339 : masque l'avis de démarrage pour `update_snooze_version` jusqu'à cette date.
    #[serde(default)]
    pub update_snooze_until: Option<String>,
    /// Version (sans préfixe `v`) concernée par le report « Plus tard » (7 jours).
    #[serde(default)]
    pub update_snooze_version: Option<String>,
    /// Dernier résultat réussi de vérification GitHub Releases.
    #[serde(default)]
    pub last_update_check: Option<LastUpdateCheck>,
}

/// Résultat d'une consultation de `releases/latest` (champs persistés dans config.json).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LastUpdateCheck {
    #[serde(default)]
    pub current: String,
    #[serde(default)]
    pub latest: String,
    #[serde(default)]
    pub update_available: bool,
    #[serde(default)]
    pub release_url: String,
    #[serde(default)]
    pub download_url: Option<String>,
    #[serde(default)]
    pub name: String,
    /// Extrait court du corps de release (pas le body complet).
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub checked_at: String,
}

fn default_true() -> bool {
    true
}
fn default_false() -> bool {
    false
}
fn default_history_max() -> u32 {
    25
}
fn default_voice_hotkey() -> String {
    "F8".into()
}
fn default_whisper_language() -> String {
    "fr".into()
}
fn default_whisper_model() -> String {
    "base".into()
}
fn default_whisper_device() -> String {
    "auto".into()
}
fn default_whisper_compute_type() -> String {
    "int8".into()
}
fn default_whisper_profile() -> String {
    "fast".into()
}
fn default_max_record_seconds() -> u32 {
    90
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            ollama_host: "http://127.0.0.1:11434".to_string(),
            selected_model: "llama3.2".to_string(),
            voice_hotkey: default_voice_hotkey(),
            whisper_language: default_whisper_language(),
            whisper_model: default_whisper_model(),
            whisper_device: default_whisper_device(),
            whisper_compute_type: default_whisper_compute_type(),
            whisper_profile: default_whisper_profile(),
            max_record_seconds: default_max_record_seconds(),
            vault_path: None,
            txt_sync_enabled: false,
            note_history_enabled: true,
            note_history_max: default_history_max(),
            check_updates_on_startup: true,
            update_snooze_until: None,
            update_snooze_version: None,
            last_update_check: None,
        }
    }
}

fn config_dir() -> Result<PathBuf, String> {
    dirs::document_dir()
        .map(|d| d.join("CyberScribeNote"))
        .ok_or_else(|| "Impossible de trouver le dossier Documents".into())
}

pub(crate) fn app_data_dir() -> Result<PathBuf, String> {
    config_dir()
}

pub fn config_path() -> Result<PathBuf, String> {
    Ok(config_dir()?.join("config.json"))
}

/// Returns the Ollama host URL (without trailing slash).
pub fn host_url() -> String {
    load_config().ollama_host.trim_end_matches('/').to_string()
}

pub fn load_config() -> AppConfig {
    config_path()
        .ok()
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|content| serde_json::from_str(&content).ok())
        .unwrap_or_default()
}

#[tauri::command]
pub fn get_app_config() -> Result<AppConfig, String> {
    Ok(load_config())
}

pub(crate) fn persist_config(config: &AppConfig) -> Result<(), String> {
    let ollama_host = validate_ollama_host(&config.ollama_host)?;
    let mut config = config.clone();
    config.ollama_host = ollama_host;

    let path = config_path()?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
    atomic_write(&path, json.as_bytes())
}

#[tauri::command]
pub fn save_app_config(mut config: AppConfig) -> Result<(), String> {
    // Le report et le dernier check sont écrits par des commandes dédiées.
    // On les relit au moment de l'enregistrement pour ne pas les écraser
    // avec une copie périmée du panneau Réglages.
    let existing = load_config();
    config.update_snooze_until = existing.update_snooze_until;
    config.update_snooze_version = existing.update_snooze_version;
    config.last_update_check = existing.last_update_check;
    persist_config(&config)
}
