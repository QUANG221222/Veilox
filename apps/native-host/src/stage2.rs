use super::{Outcome, action_name, read_frame, valid_id, write_frame};
use serde::{Deserialize, Serialize};
use std::{
    io::{self, Read, Write},
    thread,
    time::Duration,
};
use veilox_core::{MAX_INPUT_BYTES, inspect_with_policy};
use veilox_store::{Source, Store, StoreError};

pub const ORIGIN: &str = "chrome-extension://gkebfjjehoicppgdbodbocmpedallfim/";
const VERSION: u32 = 3;

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
enum Request {
    Hello {
        version: u32,
        id: String,
    },
    Inspect {
        version: u32,
        id: String,
        #[serde(rename = "policyRevision")]
        policy_revision: String,
        text: String,
    },
}

impl Request {
    fn metadata(&self) -> (u32, &str) {
        match self {
            Self::Hello { version, id } | Self::Inspect { version, id, .. } => (*version, id),
        }
    }
}

#[derive(Serialize)]
#[serde(untagged)]
enum ResponseBody {
    Ready { status: &'static str },
    Decision(Outcome),
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Reply<'a> {
    version: u32,
    id: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    policy_revision: Option<String>,
    #[serde(flatten)]
    body: ResponseBody,
}

pub fn respond(reader: &mut impl Read, writer: &mut impl Write, delay: Duration) -> io::Result<()> {
    respond_using(
        reader,
        writer,
        Store::open_local,
        || {
            #[cfg(debug_assertions)]
            if fixture_marker("VEILOX_FIXTURE_INSPECTION_MARKER") {
                return;
            }
            if !delay.is_zero() {
                thread::sleep(delay);
            }
        },
        || {
            #[cfg(debug_assertions)]
            fixture_marker("VEILOX_FIXTURE_DECISION_MARKER");
        },
    )
}

#[cfg(debug_assertions)]
fn fixture_marker(name: &str) -> bool {
    if let (Some(_), Some(marker)) = (
        std::env::var_os("VEILOX_FIXTURE_DATABASE"),
        std::env::var_os(name),
    ) {
        let marker = std::path::Path::new(&marker);
        let mode = std::fs::read_to_string(marker.with_extension("hold"));
        let _ = std::fs::write(marker, []);
        match mode.as_deref() {
            Ok("policy") => {
                let deadline = std::time::Instant::now() + Duration::from_secs(3);
                let resume = marker.with_extension("resume");
                while !resume.exists() && std::time::Instant::now() < deadline {
                    thread::sleep(Duration::from_millis(10));
                }
                return true;
            }
            Ok("timeout") => thread::sleep(Duration::from_millis(2750)),
            _ => {}
        }
    }
    false
}
fn respond_using(
    reader: &mut impl Read,
    writer: &mut impl Write,
    open: impl FnOnce() -> Result<Store, StoreError>,
    before_inspection: impl FnOnce(),
    after_decision: impl FnOnce(),
) -> io::Result<()> {
    let frame = read_frame(reader)?;
    let request = serde_json::from_slice::<Request>(&frame).ok();
    let metadata = request
        .as_ref()
        .map(Request::metadata)
        .filter(|(_, id)| valid_id(id));
    let mut reply = Reply {
        version: VERSION,
        id: metadata.map(|(_, id)| id),
        policy_revision: None,
        body: ResponseBody::Decision(Outcome::Error {
            code: "invalid_message",
        }),
    };
    if let Some((version, _)) = metadata {
        reply.body = if version == VERSION {
            match handle(
                request.as_ref().expect("metadata requires a request"),
                open,
                before_inspection,
            ) {
                Ok((revision, body)) => {
                    reply.policy_revision = Some(revision);
                    body
                }
                Err(code) => ResponseBody::Decision(Outcome::Error { code }),
            }
        } else {
            ResponseBody::Decision(Outcome::Error {
                code: "unsupported_version",
            })
        };
    }
    if matches!(reply.body, ResponseBody::Decision(Outcome::Ok { .. })) {
        after_decision();
    }
    write_frame(writer, &reply)
}

fn handle(
    request: &Request,
    open: impl FnOnce() -> Result<Store, StoreError>,
    before_inspection: impl FnOnce(),
) -> Result<(String, ResponseBody), &'static str> {
    if matches!(request, Request::Inspect { text, .. } if text.len() > MAX_INPUT_BYTES) {
        return Err("input_too_large");
    }
    let mut store = open().map_err(store_error)?;
    let snapshot = store.snapshot().map_err(store_error)?;
    let revision = snapshot.revision_token();
    let body = match request {
        Request::Hello { .. } => ResponseBody::Ready { status: "ready" },
        Request::Inspect {
            policy_revision,
            text,
            ..
        } => {
            if *policy_revision != revision {
                return Err("policy_changed");
            }
            before_inspection();
            let decision =
                inspect_with_policy(text, snapshot.policy()).map_err(|_| "inspection_error")?;
            let count = u32::try_from(decision.finding_count).map_err(|_| "inspection_error")?;
            store
                .record_decision(snapshot, Source::Chrome, decision.action, count)
                .map_err(store_error)?;
            ResponseBody::Decision(Outcome::Ok {
                action: action_name(decision.action),
            })
        }
    };
    Ok((revision, body))
}

fn store_error(error: StoreError) -> &'static str {
    match error {
        StoreError::StaleRevision => "policy_changed",
        _ => "storage_unavailable",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};
    use std::path::Path;
    use tempfile::tempdir;
    use veilox_core::{Action, EmailAction, Policy};

    fn exchange(path: &Path, request: Value, before_inspection: impl FnOnce()) -> Value {
        let mut input = Vec::new();
        write_frame(&mut input, &request).unwrap();
        let mut output = Vec::new();
        respond_using(
            &mut input.as_slice(),
            &mut output,
            || Store::open(path),
            before_inspection,
            || {},
        )
        .unwrap();
        serde_json::from_slice(&read_frame(&mut output.as_slice()).unwrap()).unwrap()
    }

    #[test]
    fn returns_readiness_and_only_correlated_action_for_stored_policy() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("test.sqlite3");
        let mut store = Store::open(&path).unwrap();
        let strict = store
            .update_policy(1, Policy::with_email_action(EmailAction::Block))
            .unwrap();
        let revision = strict.revision_token();
        assert_eq!(
            exchange(
                &path,
                json!({"version":3,"kind":"hello","id":"probe"}),
                || {}
            ),
            json!({"version":3,"id":"probe","status":"ready","policyRevision":revision}),
        );
        assert_eq!(
            exchange(
                &path,
                json!({"version":3,"kind":"inspect","id":"attempt","policyRevision":revision,"text":"Contact qa-only@example.com"}),
                || {}
            ),
            json!({"version":3,"id":"attempt","status":"ok","policyRevision":revision,"action":"block"}),
        );
        let history = store.history().unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].action, Action::Block);
        assert_eq!(history[0].source, Source::Chrome);
    }

    #[test]
    fn rejects_a_policy_change_during_inspection_without_writing_history() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("test.sqlite3");
        let mut updater = Store::open(&path).unwrap();
        let revision = updater.snapshot().unwrap().revision_token();
        let reply = exchange(
            &path,
            json!({"version":3,"kind":"inspect","id":"attempt","policyRevision":revision,"text":"test"}),
            || {
                updater
                    .update_policy(1, Policy::with_email_action(EmailAction::Block))
                    .unwrap();
            },
        );
        assert_eq!(
            reply,
            json!({"version":3,"id":"attempt","status":"error","code":"policy_changed"})
        );
        assert!(updater.history().unwrap().is_empty());
    }

    #[test]
    fn rejects_invalid_frames_and_stale_protocols() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("not-created.sqlite3");
        for (request, code) in [
            (
                json!({"version":2,"kind":"hello","id":"a"}),
                "unsupported_version",
            ),
            (
                json!({"version":3,"kind":"hello","id":"a","text":"unexpected"}),
                "invalid_message",
            ),
            (
                json!({"version":3,"kind":"inspect","id":"a","policyRevision":"old","text":"é".repeat(MAX_INPUT_BYTES / 2 + 1)}),
                "input_too_large",
            ),
        ] {
            assert_eq!(exchange(&path, request, || {})["code"], code);
            assert!(!path.exists());
        }
    }
}
