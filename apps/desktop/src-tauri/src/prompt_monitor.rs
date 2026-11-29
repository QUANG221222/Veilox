use serde::{Deserialize, Serialize};
use tauri::AppHandle;

#[cfg(windows)]
mod windows_monitor;

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MonitorStatus {
    state: &'static str,
    program: Option<String>,
    seconds: u64,
    lines: Vec<AlertLine>,
    truncated: bool,
    locale: &'static str,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AlertLine {
    line: usize,
    rule_id: &'static str,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum MonitorAction {
    Arm,
    Confirm,
    Stop,
}

#[tauri::command]
pub(crate) fn prompt_monitor_status(app: AppHandle) -> MonitorStatus {
    #[cfg(windows)]
    return windows_monitor::status(&app);

    #[cfg(not(windows))]
    {
        let _ = app;
        MonitorStatus {
            state: "unsupported",
            ..Default::default()
        }
    }
}

#[tauri::command]
pub(crate) async fn prompt_monitor_control(
    app: AppHandle,
    action: MonitorAction,
    locale: Option<String>,
) -> Result<(), &'static str> {
    #[cfg(windows)]
    return windows_monitor::control(app, action, locale.as_deref() == Some("vi"));

    #[cfg(not(windows))]
    {
        let _ = (app, action, locale);
        Err("unsupported")
    }
}

#[cfg(windows)]
pub(crate) fn setup(app: &AppHandle) {
    windows_monitor::setup(app);
}
