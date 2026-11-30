mod commands;
mod frontmatter;
mod fs_util;
mod rag_chunking;
mod rag_embed;
mod rag_hybrid;
mod net_util;
mod note_disk;
mod ollama_sanitize;
#[cfg(test)]
mod ollama_mock_http;
mod vault_history;
mod vault_path;
mod voice_cache;
mod voice_hotkey;
mod voice_util;

use commands::{
    check_app_update, create_folder, create_note, default_vault_path, delete_item, export_note,
    fetch_page_meta, get_app_config, get_note_fingerprint, import_documents, import_image,
    import_image_bytes, import_text_files, init_vault, list_note_history, list_vault,
    markitdown_install_deps, markitdown_status, move_vault_item, ollama_cancel_request,
    ollama_custom_prompt, ollama_custom_prompt_stream, ollama_delete_model,
    ollama_detect, ollama_install, ollama_proactive_suggest, ollama_pull_model,
    ollama_recommended_models, ollama_start_service, ollama_status, ollama_summarize_note,
    ollama_summarize_note_stream, ollama_transform_note, ollama_transform_note_stream, rag_query,
    rag_reindex, rag_reindex_note, rag_remove_note, rag_status,
    read_note, read_note_version, rename_note, restore_note_version, save_app_config, search_vault,
    set_vault_path, setup_voice, snooze_app_update, sync_txt_notes, voice_check_deps,
    voice_get_status, voice_install_deps, voice_list_whisper_cache, voice_models_dir,
    voice_preload_whisper_model, voice_restart, voice_toggle, write_note, OllamaCancelState,
    VoiceState,
};

use std::sync::{Arc, Mutex};
use tauri::{Manager, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(any(windows, target_os = "linux", target_os = "macos"))]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_focus();
                let _ = window.unminimize();
            }
        }));
    }

    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(Arc::new(Mutex::new(VoiceState::default())))
        .manage(OllamaCancelState::default())
        .setup(|app| {
            if let Err(e) = commands::vault::register_vault_asset_scope(app.handle()) {
                eprintln!("Asset scope vault: {e}");
            }
            if let Err(e) = setup_voice(app.handle()) {
                eprintln!("Voice setup: {e}");
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if matches!(
                event,
                WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed
            ) {
                if let Some(state) = window.try_state::<Arc<Mutex<VoiceState>>>() {
                    if let Ok(mut guard) = state.lock() {
                        guard.stop_worker();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            init_vault,
            default_vault_path,
            set_vault_path,
            list_vault,
            read_note,
            get_note_fingerprint,
            write_note,
            create_note,
            create_folder,
            delete_item,
            move_vault_item,
            rename_note,
            export_note,
            import_image,
            import_image_bytes,
            import_text_files,
            import_documents,
            markitdown_status,
            markitdown_install_deps,
            sync_txt_notes,
            list_note_history,
            read_note_version,
            restore_note_version,
            search_vault,
            get_app_config,
            save_app_config,
            ollama_detect,
            ollama_status,
            ollama_recommended_models,
            ollama_pull_model,
            ollama_delete_model,
            ollama_install,
            ollama_start_service,
            ollama_custom_prompt,
            ollama_custom_prompt_stream,
            ollama_cancel_request,
            ollama_summarize_note,
            ollama_summarize_note_stream,
            ollama_proactive_suggest,
            ollama_transform_note,
            ollama_transform_note_stream,
            rag_status,
            rag_reindex,
            rag_reindex_note,
            rag_remove_note,
            rag_query,
            voice_check_deps,
            voice_get_status,
            voice_toggle,
            voice_install_deps,
            voice_restart,
            voice_models_dir,
            voice_list_whisper_cache,
            voice_preload_whisper_model,
            fetch_page_meta,
            check_app_update,
            snooze_app_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
