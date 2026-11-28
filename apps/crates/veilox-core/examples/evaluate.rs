#[path = "../tests/support/corpus_case.rs"]
mod corpus_case;

use corpus_case::Case;
use serde::Serialize;
use std::collections::BTreeMap;
use veilox_core::{Action, inspect};

#[derive(Default, Serialize)]
struct RuleMetrics {
    labeled: usize,
    missed: usize,
}

#[derive(Default, Serialize)]
struct Report {
    drafts: usize,
    clean_drafts: usize,
    false_blocks: usize,
    unexpected_decisions: usize,
    unexpected_replacements: usize,
    rules: BTreeMap<String, RuleMetrics>,
}

fn evaluate(cases: &str, report: &mut Report) -> Result<(), Box<dyn std::error::Error>> {
    for case in serde_json::from_str::<Vec<Case>>(cases)? {
        let expected_action = case
            .expected_action()
            .ok_or_else(|| format!("unknown action for fixture {}", case.id))?;
        report.drafts += 1;
        let decision = inspect(&case.text)?;
        report.unexpected_decisions += usize::from(decision.action != expected_action);
        report.unexpected_replacements +=
            usize::from(decision.sanitized_text != case.sanitized_text);
        if expected_action == Action::Allow {
            report.clean_drafts += 1;
            report.false_blocks += usize::from(decision.action == Action::Block);
        }
        for label in case.findings {
            let expected_range = label
                .range(&case.text)
                .ok_or_else(|| format!("missing fixture label for {}", case.id))?;
            let matched = decision.findings.iter().any(|finding| {
                finding.rule_id.as_str() == label.rule && finding.range == expected_range
            });
            let metrics = report.rules.entry(label.rule).or_default();
            metrics.labeled += 1;
            metrics.missed += usize::from(!matched);
        }
    }
    Ok(())
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut report = Report::default();
    for source in [
        include_str!("../../../../fixtures/logs/cases.json"),
        include_str!("../../../../fixtures/dotenv/cases.json"),
    ] {
        evaluate(source, &mut report)?;
    }
    println!("{}", serde_json::to_string_pretty(&report)?);
    Ok(())
}
