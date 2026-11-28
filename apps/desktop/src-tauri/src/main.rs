#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;

fn main() {
    let context = tauri::generate_context!();
    #[cfg(all(windows, debug_assertions))]
    let context = with_fixture_webview(context);

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::desktop_status,
            commands::inspect_text,
            commands::load_management,
            commands::save_policy,
            commands::purge_history
        ])
        .run(context)
        .expect("failed to start VEILOX desktop");
}

#[cfg(all(windows, debug_assertions))]
fn with_fixture_webview(mut context: tauri::Context<tauri::Wry>) -> tauri::Context<tauri::Wry> {
    let port = std::env::var("VEILOX_FIXTURE_WEBVIEW_PORT")
        .ok()
        .and_then(|value| value.parse::<std::num::NonZeroU16>().ok());
    let (Some(port), Some(profile), Some(_)) = (
        port,
        std::env::var_os("VEILOX_FIXTURE_WEBVIEW_PROFILE"),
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
        window.data_directory = Some(profile.into());
        window.additional_browser_args = Some(format!(
            "--remote-debugging-address=127.0.0.1 --remote-debugging-port={port}"
        ));
    }
    context
}
