use crate::detectors::Findings;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    Allow,
    Redact,
    Block,
}

pub(super) fn decide(findings: &Findings) -> Action {
    if findings.private_key_count > 0 {
        Action::Block
    } else if findings.email_count > 0 {
        Action::Redact
    } else {
        Action::Allow
    }
}
