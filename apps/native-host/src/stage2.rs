use super::{Outcome, inspect_text, read_frame, valid_id, write_frame};
use serde::{Deserialize, Serialize};
use std::{
    io::{self, Read, Write},
    time::Duration,
};

pub const ORIGIN: &str = "chrome-extension://gkebfjjehoicppgdbodbocmpedallfim/";
const VERSION: u32 = 2;
const POLICY: &str = "stage1a-v1";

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
enum ResultBody {
    Ready { status: &'static str },
    Decision(Outcome),
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Reply<'a> {
    version: u32,
    id: Option<&'a str>,
    policy_revision: &'static str,
    #[serde(flatten)]
    body: ResultBody,
}

pub fn respond(reader: &mut impl Read, writer: &mut impl Write, delay: Duration) -> io::Result<()> {
    let frame = read_frame(reader)?;
    let request = serde_json::from_slice::<Request>(&frame).ok();
    let metadata = request
        .as_ref()
        .map(Request::metadata)
        .filter(|(_, id)| valid_id(id));
    let body = match (metadata, request.as_ref()) {
        (Some((VERSION, _)), Some(Request::Hello { .. })) => ResultBody::Ready { status: "ready" },
        (
            Some((VERSION, _)),
            Some(Request::Inspect {
                policy_revision,
                text,
                ..
            }),
        ) if policy_revision == POLICY => ResultBody::Decision(inspect_text(text, delay)),
        (Some((VERSION, _)), Some(Request::Inspect { .. })) => {
            ResultBody::Decision(Outcome::Error {
                code: "policy_mismatch",
            })
        }
        (Some(_), _) => ResultBody::Decision(Outcome::Error {
            code: "unsupported_version",
        }),
        (None, _) => ResultBody::Decision(Outcome::Error {
            code: "invalid_message",
        }),
    };
    write_frame(
        writer,
        &Reply {
            version: VERSION,
            id: metadata.map(|(_, id)| id),
            policy_revision: POLICY,
            body,
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn exchange(request: Value) -> Value {
        let mut input = Vec::new();
        write_frame(&mut input, &request).unwrap();
        let mut output = Vec::new();
        respond(&mut input.as_slice(), &mut output, Duration::ZERO).unwrap();
        serde_json::from_slice(&read_frame(&mut output.as_slice()).unwrap()).unwrap()
    }

    #[test]
    fn reports_readiness_and_only_the_correlated_inspection_action() {
        assert_eq!(
            exchange(json!({"version":2,"kind":"hello","id":"probe-1"})),
            json!({"version":2,"id":"probe-1","status":"ready","policyRevision":POLICY})
        );
        assert_eq!(
            exchange(
                json!({"version":2,"kind":"inspect","id":"probe-2","policyRevision":POLICY,"text":"API_KEY=synthetic-stage2-key"})
            ),
            json!({"version":2,"id":"probe-2","status":"ok","policyRevision":POLICY,"action":"block"})
        );
    }

    #[test]
    fn rejects_incompatible_or_malformed_messages() {
        for (request, code) in [
            (
                json!({"version":1,"kind":"hello","id":"a"}),
                "unsupported_version",
            ),
            (
                json!({"version":2,"kind":"hello","id":"a","text":"unexpected"}),
                "invalid_message",
            ),
            (
                json!({"version":2,"kind":"inspect","id":"a","policyRevision":"other","text":"synthetic"}),
                "policy_mismatch",
            ),
        ] {
            assert_eq!(exchange(request)["code"], code);
        }
    }
}
