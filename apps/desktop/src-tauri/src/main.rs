#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod prompt_monitor;
mod rewrite;

fn main() {
    let context = tauri::generate_context!();
    #[cfg(all(windows, debug_assertions))]
    let context = with_fixture_webview(context);

    tauri::Builder::default()
        .setup(|app| {
            #[cfg(windows)]
            prompt_monitor::setup(app.handle());
            #[cfg(not(windows))]
            let _ = app;
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(windows)]
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                use tauri::Manager;
                if let Some(alert) = window.app_handle().get_webview_window("prompt-alert") {
                    let _ = alert.close();
                }
            }
            #[cfg(not(windows))]
            let _ = (window, event);
        })
        .invoke_handler(tauri::generate_handler![
            commands::desktop_status,
            commands::inspect_lines,
            commands::inspect_text,
            commands::load_management,
            commands::save_policy,
            commands::purge_history,
            prompt_monitor::prompt_monitor_control,
            prompt_monitor::prompt_monitor_status,
            rewrite::rewrite_prompt
        ])
        .run(context)
        .expect("failed to start VEILOX desktop");
}

#[cfg(all(windows, debug_assertions))]
fn with_fixture_webview(mut context: tauri::Context<tauri::Wry>) -> tauri::Context<tauri::Wry> {
    let port = std::env::var("VEILOX_FIXTURE_WEBVIEW_PORT")
        .ok()
        .and_then(|value| value.parse::<std::num::NonZeroU16>().ok());
    let (Some(port), Some(_), Some(_)) = (
        port,
        std::env::var_os("WEBVIEW2_USER_DATA_FOLDER"),
        std::env::var_os("VEILOX_FIXTURE_DATABASE"),
    ) else {
        return context;
    };
    if let Some(window) = context
        .config_mut()
        .app
        .windows
        .iter_mut()
        .find(|window| window.label == "main")
    {
        window.additional_browser_args = Some(format!(
            "--remote-debugging-address=127.0.0.1 --remote-debugging-port={port}"
        ));
    }
    context
}
