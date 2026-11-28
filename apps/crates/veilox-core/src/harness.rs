use crate::{
    detectors::{self, Finding},
    policy::{Action, Policy},
    redact,
};
use std::fmt;

pub const MAX_INPUT_BYTES: usize = 64 * 1024;

pub struct Decision {
    pub action: Action,
    pub finding_count: usize,
    pub findings: Vec<Finding>,
    pub sanitized_text: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InspectionError {
    InputTooLarge,
    RedactionVerificationFailed,
}

impl fmt::Display for InspectionError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InputTooLarge => write!(formatter, "input exceeds {MAX_INPUT_BYTES} bytes"),
            Self::RedactionVerificationFailed => {
                formatter.write_str("redaction verification failed")
            }
        }
    }
}

impl std::error::Error for InspectionError {}

/// Inspects UTF-8 text using the initial built-in policy.
pub fn inspect(text: &str) -> Result<Decision, InspectionError> {
    inspect_with_policy(text, &Policy::default())
}

/// Inspects UTF-8 text using a validated policy.
pub fn inspect_with_policy(text: &str, policy: &Policy) -> Result<Decision, InspectionError> {
    if text.len() > MAX_INPUT_BYTES {
        return Err(InspectionError::InputTooLarge);
    }

    let findings = detectors::detect(text);
    let action = policy.decide(&findings);

    let sanitized_text = if action == Action::Redact {
        let sanitized = redact::redact_emails(text);
        if sanitized.len() > MAX_INPUT_BYTES || !detectors::detect(&sanitized).is_empty() {
            return Err(InspectionError::RedactionVerificationFailed);
        }
        Some(sanitized.into_owned())
    } else {
        None
    };

    Ok(Decision {
        action,
        finding_count: findings.len(),
        findings,
        sanitized_text,
    })
}
