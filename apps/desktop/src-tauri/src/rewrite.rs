use crate::commands::{InspectionFailure, with_store};
use serde::Serialize;
use veilox_desktop::rewrite_engine::{self, MODEL, RewriteError};
use veilox_store::PolicySnapshot;

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub(crate) enum RewriteFailure {
    Inspection(InspectionFailure),
    Rewrite(RewriteError),
}

impl From<InspectionFailure> for RewriteFailure {
    fn from(error: InspectionFailure) -> Self {
        Self::Inspection(error)
    }
}

impl From<RewriteError> for RewriteFailure {
    fn from(error: RewriteError) -> Self {
        Self::Rewrite(error)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RewriteResult {
    rewritten_text: String,
    input_redacted: bool,
}

#[tauri::command]
pub(crate) async fn rewrite_prompt(text: String) -> Result<RewriteResult, RewriteFailure> {
    rewrite_engine::validate_draft(&text)?;
    let before = policy_snapshot().await?;
    let input = rewrite_engine::prepare(&text, before.policy())?;
    let rewritten_text = rewrite_engine::generate(local_port(), MODEL, &input, None).await?;
    let after = policy_snapshot().await?;
    if before.revision_token() != after.revision_token() {
        return Err(InspectionFailure::StalePolicy.into());
    }
    rewrite_engine::verify_rewrite(&input, &rewritten_text, after.policy())?;
    Ok(RewriteResult {
        rewritten_text,
        input_redacted: input.input_redacted,
    })
}

async fn policy_snapshot() -> Result<PolicySnapshot, InspectionFailure> {
    with_store(|store| Ok(store.snapshot()?)).await
}

fn local_port() -> u16 {
    #[cfg(debug_assertions)]
    if std::env::var_os("VEILOX_FIXTURE_DATABASE").is_some()
        && let Ok(value) = std::env::var("VEILOX_FIXTURE_OLLAMA_PORT")
        && let Ok(port) = value.parse::<std::num::NonZeroU16>()
    {
        return port.get();
    }
    11434
}
