use crate::detectors::{Finding, RuleId};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    Allow,
    Redact,
    Block,
}

pub(super) fn decide(findings: &[Finding]) -> Action {
    if findings
        .iter()
        .any(|finding| finding.rule_id != RuleId::Email)
    {
        Action::Block
    } else if findings.is_empty() {
        Action::Allow
    } else {
        Action::Redact
    }
}
