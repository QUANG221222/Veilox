#[path = "support/corpus_case.rs"]
mod corpus_case;

use corpus_case::Case;
use veilox_core::inspect;

fn assert_cases(corpus: &str) {
    let cases: Vec<Case> =
        serde_json::from_str(corpus).expect("credential corpus must be valid JSON");
    assert!(!cases.is_empty(), "credential corpus must contain cases");
    for case in cases {
        let expected_action = case
            .expected_action()
            .unwrap_or_else(|| panic!("unknown action in {}", case.id));
        let decision = inspect(&case.text).unwrap_or_else(|error| panic!("{}: {error}", case.id));
        assert_eq!(decision.action, expected_action, "{}", case.id);
        assert_eq!(decision.finding_count, case.findings.len(), "{}", case.id);
        assert_eq!(decision.findings.len(), case.findings.len(), "{}", case.id);
        assert_eq!(decision.sanitized_text, case.sanitized_text, "{}", case.id);

        for (actual, expected) in decision.findings.iter().zip(case.findings) {
            let range = expected
                .range(&case.text)
                .unwrap_or_else(|| panic!("expected fixture match is missing in {}", case.id));
            assert_eq!(actual.rule_id.as_str(), expected.rule, "{}", case.id);
            assert_eq!(actual.range, range, "{}", case.id);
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
