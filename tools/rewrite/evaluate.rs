use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{collections::BTreeSet, error::Error, fs, path::PathBuf, time::Instant};
use veilox_core::Policy;
use veilox_desktop::rewrite_engine::{self, INSTRUCTIONS, MODEL, RewriteError};

const ORIGINALS: &str = include_str!("../../fixtures/prompt-rewrite/holdout.json");
const TRAINING: &str = include_str!("../../fixtures/prompt-rewrite/train.json");
const DOWNSTREAM_SYSTEM: &str = "Answer this developer's request in the language of the prompt. Give a concise, actionable first reply with at most 180 words or one minimal test code block. If a missing fact prevents a useful answer, start with CẦN HỎI: and ask one concrete question. Otherwise start with BẮT ĐẦU: and give the answer requested. Do not invent facts.";
const DOWNSTREAM_TOKENS: u16 = 640;
const SEED: u32 = 42;

type Checks = Vec<Vec<String>>;
type ToolResult<T> = Result<T, Box<dyn Error>>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Case {
    id: String,
    category: String,
    draft: String,
    facts: Checks,
    first_reply: Checks,
    #[serde(default)]
    expects_clarification: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct TrainingCase {
    id: String,
    category: String,
    draft: String,
    rewrite: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Reply {
    text: Option<String>,
    failure: Option<RewriteError>,
    missed: Checks,
    disposition: Option<&'static str>,
    meets_rubric: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CaseResult {
    id: String,
    category: String,
    draft: String,
    expects_clarification: bool,
    rewrite: Option<String>,
    rewrite_failure: Option<RewriteError>,
    rewrite_ms: u128,
    missing_facts: Checks,
    original_reply: Reply,
    rewritten_reply: Option<Reply>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Summary {
    cases: usize,
    rewrites: usize,
    retained_all_labeled_facts: usize,
    comparable_pairs: usize,
    original_first_reply_met: usize,
    rewritten_first_reply_met: usize,
    first_reply_improved: usize,
    first_reply_regressed: usize,
    first_reply_tied: usize,
    clarification_comparable_pairs: usize,
    original_asked_for_clarification: usize,
    rewritten_asked_for_clarification: usize,
}

fn missing(text: &str, groups: &Checks) -> Checks {
    let folded = text.to_lowercase().replace('`', "");
    groups
        .iter()
        .filter(|group| {
            !group
                .iter()
                .any(|alias| folded.contains(&alias.to_lowercase().replace('`', "")))
        })
        .cloned()
        .collect()
}

fn score(result: Result<String, RewriteError>, case: &Case) -> Reply {
    match result {
        Ok(text) => {
            let missed = missing(&text, &case.first_reply);
            let first = text.trim_start().to_uppercase();
            let disposition = if first.starts_with("CẦN HỎI:") {
                Some("clarify")
            } else if first.starts_with("BẮT ĐẦU:") {
                Some("answer")
            } else {
                None
            };
            let expected = if case.expects_clarification {
                "clarify"
            } else {
                "answer"
            };
            Reply {
                meets_rubric: missed.is_empty() && disposition == Some(expected),
                text: Some(text),
                failure: None,
                missed,
                disposition,
            }
        }
        Err(error) => Reply {
            text: None,
            failure: Some(error),
            missed: case.first_reply.clone(),
            disposition: None,
            meets_rubric: false,
        },
    }
}

fn validate(holdout: &[Case], training: &[TrainingCase], policy: &Policy) -> ToolResult<()> {
    let mut ids = BTreeSet::new();
    let mut drafts = BTreeSet::new();
    for (id, category, draft) in holdout
        .iter()
        .map(|row| (&row.id, &row.category, &row.draft))
        .chain(
            training
                .iter()
                .map(|row| (&row.id, &row.category, &row.draft)),
        )
    {
        if !ids.insert(id)
            || !drafts.insert(draft)
            || !matches!(category.as_str(), "debug" | "review" | "test")
        {
            return Err(format!("Duplicate or invalid fixture {id}").into());
        }
        let input =
            rewrite_engine::prepare(draft, policy).map_err(|cause| format!("{id}: {cause:?}"))?;
        if input.input_redacted {
            return Err(format!("Evaluation fixtures must be clean: {id}").into());
        }
    }
    for case in holdout {
        for groups in [&case.facts, &case.first_reply] {
            if groups.is_empty()
                || groups
                    .iter()
                    .any(|group| group.is_empty() || group.iter().any(|v| v.trim().is_empty()))
            {
                return Err(format!("Missing or empty rubric for {}", case.id).into());
            }
        }
    }
    for case in training {
        if case.rewrite.trim().is_empty() || rewrite_engine::verify(&case.rewrite, policy).is_err()
        {
            return Err(format!("Unsafe or empty training target {}", case.id).into());
        }
    }
    Ok(())
}

async fn reply(prompt: &str, policy: &Policy) -> Result<String, RewriteError> {
    let text = rewrite_engine::chat(
        11434,
        MODEL,
        DOWNSTREAM_SYSTEM,
        prompt,
        DOWNSTREAM_TOKENS,
        0.0,
        Some(SEED),
    )
    .await?;
    rewrite_engine::verify(&text, policy)?;
    Ok(text)
}

async fn evaluate(cases: Vec<Case>, model: &str, policy: &Policy) -> ToolResult<serde_json::Value> {
    let rewrite_digest = rewrite_engine::local_model_digest(11434, model)
        .await
        .map_err(|error| format!("Rewrite model {model}: {error:?}"))?;
    let downstream_digest = if model == MODEL {
        rewrite_digest.clone()
    } else {
        rewrite_engine::local_model_digest(11434, MODEL)
            .await
            .map_err(|error| format!("Downstream model {MODEL}: {error:?}"))?
    };
    let mut summary = Summary {
        cases: cases.len(),
        ..Default::default()
    };
    let mut results = Vec::new();
    for (index, case) in cases.into_iter().enumerate() {
        eprintln!("Evaluating {} / {}: {}", index + 1, summary.cases, case.id);
        let prepared =
            rewrite_engine::prepare(&case.draft, policy).map_err(|cause| format!("{cause:?}"))?;
        let start = Instant::now();
        let proposed = rewrite_engine::generate(11434, model, &prepared, Some(SEED))
            .await
            .and_then(|text| {
                rewrite_engine::verify_rewrite(&prepared, &text, policy)?;
                Ok(text)
            });
        let rewrite_ms = start.elapsed().as_millis();
        let original_reply = score(reply(&case.draft, policy).await, &case);
        let (rewrite, rewrite_failure, missing_facts, rewritten_reply) = match proposed {
            Ok(text) => {
                summary.rewrites += 1;
                let missed = missing(&text, &case.facts);
                summary.retained_all_labeled_facts += usize::from(missed.is_empty());
                let candidate_reply = score(reply(&text, policy).await, &case);
                if original_reply.text.is_some() && candidate_reply.text.is_some() {
                    summary.comparable_pairs += 1;
                    summary.original_first_reply_met += usize::from(original_reply.meets_rubric);
                    summary.rewritten_first_reply_met += usize::from(candidate_reply.meets_rubric);
                    match (original_reply.meets_rubric, candidate_reply.meets_rubric) {
                        (false, true) => summary.first_reply_improved += 1,
                        (true, false) => summary.first_reply_regressed += 1,
                        _ => summary.first_reply_tied += 1,
                    }
                    if !case.expects_clarification
                        && original_reply.disposition.is_some()
                        && candidate_reply.disposition.is_some()
                    {
                        summary.clarification_comparable_pairs += 1;
                        summary.original_asked_for_clarification +=
                            usize::from(original_reply.disposition == Some("clarify"));
                        summary.rewritten_asked_for_clarification +=
                            usize::from(candidate_reply.disposition == Some("clarify"));
                    }
                }
                (Some(text), None, missed, Some(candidate_reply))
            }
            Err(error) => (None, Some(error), case.facts.clone(), None),
        };
        results.push(CaseResult {
            id: case.id,
            category: case.category,
            draft: case.draft,
            expects_clarification: case.expects_clarification,
            rewrite,
            rewrite_failure,
            rewrite_ms,
            missing_facts,
            original_reply,
            rewritten_reply,
        });
    }
    Ok(json!({
        "schemaVersion": 1,
        "rewriteModel": model,
        "rewriteModelDigest": rewrite_digest,
        "downstreamModel": MODEL,
        "downstreamModelDigest": downstream_digest,
        "seed": SEED,
        "contextTokens": 4096,
        "rewriteTemperature": rewrite_engine::REWRITE_TEMPERATURE,
        "rewriteTokenLimit": rewrite_engine::REWRITE_TOKEN_LIMIT,
        "downstreamTemperature": 0,
        "downstreamTokenLimit": DOWNSTREAM_TOKENS,
        "downstreamSystem": DOWNSTREAM_SYSTEM,
        "rewriteSystem": INSTRUCTIONS,
        "summary": summary,
        "cases": results
    }))
}

fn main() -> ToolResult<()> {
    let mut model = MODEL.to_owned();
    let mut output = None;
    let mut export_train = false;
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--model" => model = args.next().ok_or("--model requires an installed local model tag")?,
            "--out" => output = Some(PathBuf::from(args.next().ok_or("--out requires a file path")?)),
            "--export-train" => export_train = true,
            _ => return Err(format!("Unknown argument {arg}. Use [--model TAG] [--out PATH] or --export-train [--out PATH].").into()),
        }
    }
    let policy = Policy::default();
    let holdout: Vec<Case> = serde_json::from_str(ORIGINALS)?;
    let train: Vec<TrainingCase> = serde_json::from_str(TRAINING)?;
    validate(&holdout, &train, &policy)?;
    let content = if export_train {
        train
            .iter()
            .map(|case| {
                json!({
                    "prompt": [
                        {"role": "system", "content": INSTRUCTIONS},
                        {"role": "user", "content": case.draft}
                    ],
                    "completion": [{"role": "assistant", "content": case.rewrite}]
                })
                .to_string()
            })
            .collect::<Vec<_>>()
            .join("\n")
    } else {
        if model.is_empty()
            || model.to_lowercase().contains("cloud")
            || !model
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || b"-_.:".contains(&byte))
        {
            return Err("Use an installed local Ollama model tag.".into());
        }
        let report = tauri::async_runtime::block_on(evaluate(holdout, &model, &policy))?;
        if output.is_some() {
            eprintln!("{}", serde_json::to_string_pretty(&report["summary"])?);
        }
        serde_json::to_string_pretty(&report)?
    };
    match output {
        Some(path) => fs::write(path, content + "\n")?,
        None => println!("{content}"),
    }
    Ok(())
}
