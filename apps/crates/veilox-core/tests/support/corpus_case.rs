use serde::Deserialize;
use std::ops::Range;
use veilox_core::Action;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Case {
    pub id: String,
    pub text: String,
    pub action: String,
    pub findings: Vec<ExpectedFinding>,
    pub sanitized_text: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ExpectedFinding {
    pub rule: String,
    value: String,
    #[serde(default)]
    occurrence: usize,
}

impl Case {
    pub fn expected_action(&self) -> Option<Action> {
        match self.action.as_str() {
            "allow" => Some(Action::Allow),
            "redact" => Some(Action::Redact),
            "block" => Some(Action::Block),
            _ => None,
        }
    }
}

impl ExpectedFinding {
    pub fn range(&self, text: &str) -> Option<Range<usize>> {
        let (start, _) = text.match_indices(&self.value).nth(self.occurrence)?;
        Some(start..start + self.value.len())
    }
}
