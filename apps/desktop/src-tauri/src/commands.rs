use serde::Serialize;
use veilox_core::{Action, InspectionError, MAX_INPUT_BYTES, inspect};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DesktopStatus {
    version: &'static str,
    max_input_bytes: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InspectionResponse {
    action: InspectionAction,
    finding_count: usize,
    sanitized_text: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
enum InspectionAction {
    Allow,
    Redact,
    Block,
}

#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum InspectionFailure {
    InputTooLarge,
    VerificationFailed,
    CoreUnavailable,
}

#[tauri::command]
pub(crate) fn desktop_status() -> DesktopStatus {
    DesktopStatus {
        version: env!("CARGO_PKG_VERSION"),
        max_input_bytes: MAX_INPUT_BYTES,
    }
}

#[tauri::command]
pub(crate) async fn inspect_text(text: String) -> Result<InspectionResponse, InspectionFailure> {
    tauri::async_runtime::spawn_blocking(move || {
        let decision = inspect(&text).map_err(|error| match error {
            InspectionError::InputTooLarge => InspectionFailure::InputTooLarge,
            InspectionError::RedactionVerificationFailed => InspectionFailure::VerificationFailed,
        })?;

        Ok(InspectionResponse {
            action: match decision.action {
                Action::Allow => InspectionAction::Allow,
                Action::Redact => InspectionAction::Redact,
                Action::Block => InspectionAction::Block,
            },
            finding_count: decision.finding_count,
            sanitized_text: decision.sanitized_text,
        })
    })
    .await
    .map_err(|_| InspectionFailure::CoreUnavailable)?
}
