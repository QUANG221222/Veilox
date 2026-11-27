use serde::Deserialize;
use veilox_core::{Action, inspect};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Case {
    id: String,
    text: String,
    action: String,
    findings: Vec<ExpectedFinding>,
    sanitized_text: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ExpectedFinding {
    rule: String,
    value: String,
    #[serde(default)]
    occurrence: usize,
}

fn assert_cases(corpus: &str) {
    let cases: Vec<Case> =
        serde_json::from_str(corpus).expect("credential corpus must be valid JSON");
    assert!(!cases.is_empty(), "credential corpus must contain cases");
    for case in cases {
        let expected_action = match case.action.as_str() {
            "allow" => Action::Allow,
            "redact" => Action::Redact,
            "block" => Action::Block,
            other => panic!("unknown action {other} in {}", case.id),
        };
        let decision = inspect(&case.text).unwrap_or_else(|error| panic!("{}: {error}", case.id));
        assert_eq!(decision.action, expected_action, "{}", case.id);
        assert_eq!(decision.finding_count, case.findings.len(), "{}", case.id);
        assert_eq!(decision.findings.len(), case.findings.len(), "{}", case.id);
        assert_eq!(decision.sanitized_text, case.sanitized_text, "{}", case.id);

        for (actual, expected) in decision.findings.iter().zip(case.findings) {
            let (start, _) = case
                .text
                .match_indices(&expected.value)
                .nth(expected.occurrence)
                .unwrap_or_else(|| panic!("expected fixture match is missing in {}", case.id));
            assert_eq!(actual.rule_id.as_str(), expected.rule, "{}", case.id);
            assert_eq!(
                actual.range,
                start..start + expected.value.len(),
                "{}",
                case.id
            );
        }
    }
}

#[test]
fn checks_log_fixtures() {
    assert_cases(include_str!("../../../../fixtures/logs/cases.json"));
}

#[test]
fn checks_dotenv_fixtures() {
    assert_cases(include_str!("../../../../fixtures/dotenv/cases.json"));
}
