mod capture;
mod windows;

use capture::{CaptureStore, capture_all_screens, crop_and_save, get_screen_capture};
use windows::{close_capture_window, create_overlay_window};

#[tauri::command]
fn exit_app(app: tauri::AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(CaptureStore::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .invoke_handler(tauri::generate_handler![
            capture_all_screens,
            get_screen_capture,
            crop_and_save,
            create_overlay_window,
            close_capture_window,
            exit_app
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
