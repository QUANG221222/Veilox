use crate::detectors::{Finding, RuleId};
use serde::Deserialize;
use std::fmt;

const SCHEMA_VERSION: u32 = 1;
const MAX_POLICY_BYTES: usize = 4096;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    Allow,
    Redact,
    Block,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub enum EmailAction {
    #[default]
    Redact,
    Block,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct Policy {
    email_action: EmailAction,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PolicyDocument {
    schema_version: u32,
    email_action: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PolicyError {
    TooLarge,
    InvalidDocument,
    UnsupportedSchema,
}

impl fmt::Display for PolicyError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(match self {
            Self::TooLarge => "policy exceeds 4096 UTF-8 bytes",
            Self::InvalidDocument => "invalid policy document",
            Self::UnsupportedSchema => "unsupported policy schema version",
        })
    }
}

impl std::error::Error for PolicyError {}

impl Policy {
    pub const fn with_email_action(email_action: EmailAction) -> Self {
        Self { email_action }
    }

    pub const fn email_action(&self) -> EmailAction {
        self.email_action
    }

    /// Loads a versioned policy. Errors omit the input and parser details.
    pub fn from_json(text: &str) -> Result<Self, PolicyError> {
        if text.len() > MAX_POLICY_BYTES {
            return Err(PolicyError::TooLarge);
        }
        if !text.trim_start().starts_with('{') {
            return Err(PolicyError::InvalidDocument);
        }
        let document: PolicyDocument =
            serde_json::from_str(text).map_err(|_| PolicyError::InvalidDocument)?;
        if document.schema_version != SCHEMA_VERSION {
            return Err(PolicyError::UnsupportedSchema);
        }
        let email_action = match document.email_action.as_str() {
            "redact" => EmailAction::Redact,
            "block" => EmailAction::Block,
            _ => return Err(PolicyError::InvalidDocument),
        };
        Ok(Self { email_action })
    }

    pub(super) fn decide(&self, findings: &[Finding]) -> Action {
        if findings.is_empty() {
            Action::Allow
        } else if self.email_action == EmailAction::Block
            || findings
                .iter()
                .any(|finding| finding.rule_id != RuleId::Email)
        {
            Action::Block
        } else {
            Action::Redact
        }
    }
}
