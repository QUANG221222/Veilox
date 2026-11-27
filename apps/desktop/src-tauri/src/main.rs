#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::desktop_status,
            commands::inspect_text
        ])
        .run(tauri::generate_context!())
        .expect("failed to start VEILOX desktop");
}
