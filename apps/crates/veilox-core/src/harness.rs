use crate::{
    detectors::{self, Finding},
    policy::{Action, Policy},
    redact,
};
use std::{collections::BTreeSet, fmt};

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

/// Finds rule matches without deciding a policy action or producing replacement text.
fn find_matches(text: &str) -> Result<Vec<Finding>, InspectionError> {
    if text.len() > MAX_INPUT_BYTES {
        return Err(InspectionError::InputTooLarge);
    }
    Ok(detectors::detect(text))
}

/// Reports each matching rule once per line, with one-based line numbers.
pub fn find_matching_lines(
    text: &str,
) -> Result<BTreeSet<(usize, detectors::RuleId)>, InspectionError> {
    let findings = find_matches(text)?;
    let mut breaks = text
        .match_indices('\n')
        .map(|(offset, _)| offset)
        .peekable();
    let mut line = 1;
    let mut lines = BTreeSet::new();
    for finding in findings {
        while breaks
            .next_if(|offset| *offset < finding.range.start)
            .is_some()
        {
            line += 1;
        }
        lines.insert((line, finding.rule_id));
    }
    Ok(lines)
}

/// Inspects UTF-8 text using a validated policy.
pub fn inspect_with_policy(text: &str, policy: &Policy) -> Result<Decision, InspectionError> {
    let findings = find_matches(text)?;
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
