use serde::{Deserialize, Serialize};
use veilox_core::{
    Action, EmailAction, InspectionError, MAX_INPUT_BYTES, Policy, find_matching_lines,
    inspect_with_policy,
};
use veilox_store::{HistoryEntry, PolicySnapshot, Source, Store, StoreError};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DesktopStatus {
    version: &'static str,
    max_input_bytes: usize,
    max_rewrite_input_bytes: usize,
    external_prompt_monitor: bool,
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

impl From<Action> for InspectionAction {
    fn from(action: Action) -> Self {
        match action {
            Action::Allow => Self::Allow,
            Action::Redact => Self::Redact,
            Action::Block => Self::Block,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum InspectionFailure {
    InputTooLarge,
    VerificationFailed,
    CoreUnavailable,
    StorageUnavailable,
    UnsupportedStorage,
    StalePolicy,
}

impl From<StoreError> for InspectionFailure {
    fn from(error: StoreError) -> Self {
        match error {
            StoreError::StaleRevision => Self::StalePolicy,
            StoreError::UnsupportedSchema => Self::UnsupportedStorage,
            _ => Self::StorageUnavailable,
        }
    }
}

impl From<InspectionError> for InspectionFailure {
    fn from(error: InspectionError) -> Self {
        match error {
            InspectionError::InputTooLarge => Self::InputTooLarge,
            InspectionError::RedactionVerificationFailed => Self::VerificationFailed,
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum EmailSetting {
    Redact,
    Block,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PolicyState {
    revision: u32,
    email_action: EmailSetting,
}

impl From<PolicySnapshot> for PolicyState {
    fn from(snapshot: PolicySnapshot) -> Self {
        Self {
            revision: snapshot.revision(),
            email_action: match snapshot.policy().email_action() {
                EmailAction::Redact => EmailSetting::Redact,
                EmailAction::Block => EmailSetting::Block,
            },
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HistoryRow {
    timestamp_seconds: i64,
    source: &'static str,
    action: InspectionAction,
    finding_count: u32,
    policy_revision: u32,
}

impl From<HistoryEntry> for HistoryRow {
    fn from(entry: HistoryEntry) -> Self {
        Self {
            timestamp_seconds: entry.timestamp_seconds,
            source: match entry.source {
                Source::Desktop => "desktop",
                Source::Chrome => "chrome",
            },
            action: entry.action.into(),
            finding_count: entry.finding_count,
            policy_revision: entry.policy_revision,
        }
    }
}

#[derive(Serialize)]
pub(crate) struct ManagementState {
    policy: PolicyState,
    history: Vec<HistoryRow>,
}

#[tauri::command]
pub(crate) fn desktop_status() -> DesktopStatus {
    DesktopStatus {
        version: env!("CARGO_PKG_VERSION"),
        max_input_bytes: MAX_INPUT_BYTES,
        max_rewrite_input_bytes: veilox_desktop::rewrite_engine::MAX_REWRITE_INPUT_BYTES,
        external_prompt_monitor: cfg!(windows),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LineFinding {
    line: usize,
    rule_id: &'static str,
}

#[tauri::command]
pub(crate) async fn inspect_lines(text: String) -> Result<Vec<LineFinding>, InspectionFailure> {
    Ok(find_matching_lines(&text)?
        .into_iter()
        .map(|(line, rule_id)| LineFinding {
            line,
            rule_id: rule_id.as_str(),
        })
        .collect())
}

#[tauri::command]
pub(crate) async fn inspect_text(text: String) -> Result<InspectionResponse, InspectionFailure> {
    if text.len() > MAX_INPUT_BYTES {
        return Err(InspectionFailure::InputTooLarge);
    }
    with_store(move |store| inspect_on_store(store, &text)).await
}

fn inspect_on_store(
    store: &mut Store,
    text: &str,
) -> Result<InspectionResponse, InspectionFailure> {
    let snapshot = store.snapshot()?;
    let decision = inspect_with_policy(text, snapshot.policy())?;
    let count =
        u32::try_from(decision.finding_count).map_err(|_| InspectionFailure::CoreUnavailable)?;
    store.record_decision(snapshot, Source::Desktop, decision.action, count)?;
    Ok(InspectionResponse {
        action: decision.action.into(),
        finding_count: decision.finding_count,
        sanitized_text: decision.sanitized_text,
    })
}

#[tauri::command]
pub(crate) async fn load_management() -> Result<ManagementState, InspectionFailure> {
    with_store(|store| {
        Ok(ManagementState {
            policy: store.snapshot()?.into(),
            history: store.history()?.into_iter().map(HistoryRow::from).collect(),
        })
    })
    .await
}

#[tauri::command]
pub(crate) async fn save_policy(
    expected_revision: u32,
    email_action: EmailSetting,
) -> Result<PolicyState, InspectionFailure> {
    with_store(move |store| {
        let rule = match email_action {
            EmailSetting::Redact => EmailAction::Redact,
            EmailSetting::Block => EmailAction::Block,
        };
        Ok(store
            .update_policy(expected_revision, Policy::with_email_action(rule))?
            .into())
    })
    .await
}

#[tauri::command]
pub(crate) async fn purge_history() -> Result<(), InspectionFailure> {
    with_store(|store| Ok(store.purge()?)).await
}

pub(crate) async fn with_store<T: Send + 'static>(
    action: impl FnOnce(&mut Store) -> Result<T, InspectionFailure> + Send + 'static,
) -> Result<T, InspectionFailure> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut store = Store::open_local()?;
        action(&mut store)
    })
    .await
    .map_err(|_| InspectionFailure::CoreUnavailable)?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn playground_uses_active_policy_and_records_only_decision_metadata() {
        let mut store = Store::open(Path::new(":memory:")).unwrap();
        let draft = "Report for qa-only@example.com";
        let default = inspect_on_store(&mut store, draft).unwrap();
        assert!(matches!(default.action, InspectionAction::Redact));
        assert_eq!(
            default.sanitized_text.as_deref(),
            Some("Report for [REDACTED_EMAIL]")
        );

        let previous = store.snapshot().unwrap();
        let strict = store
            .update_policy(
                previous.revision(),
                Policy::with_email_action(EmailAction::Block),
            )
            .unwrap();
        let blocked = inspect_on_store(&mut store, draft).unwrap();
        assert!(matches!(blocked.action, InspectionAction::Block));
        assert!(blocked.sanitized_text.is_none());
        let history = store.history().unwrap();
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].source, Source::Desktop);
        assert_eq!(history[0].action, Action::Block);
        assert_eq!(history[0].finding_count, 1);
        assert_eq!(history[0].policy_revision, strict.revision());
        store.purge().unwrap();
        assert!(store.history().unwrap().is_empty());
    }
}
