use serde::{Deserialize, Serialize};
use std::{
    env,
    io::{self, Read, Write},
    process::ExitCode,
    thread,
    time::Duration,
};
use veilox_core::{Action, InspectionError, MAX_INPUT_BYTES, inspect};

mod stage2;

const ALLOWED_ORIGIN: &str = "chrome-extension://dochdflcpoelhaafcnjankebgkhgichb/";
const VERSION: u32 = 1;
const MAX_FRAME_BYTES: usize = 400 * 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    version: u32,
    kind: String,
    id: String,
    text: String,
}

#[derive(Serialize)]
struct Response<'a> {
    version: u32,
    id: Option<&'a str>,
    #[serde(flatten)]
    outcome: Outcome,
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
enum Outcome {
    Ok { action: &'static str },
    Error { code: &'static str },
}

fn action_name(action: Action) -> &'static str {
    match action {
        Action::Allow => "allow",
        Action::Block => "block",
        Action::Redact => "redact",
    }
}

fn read_frame(reader: &mut impl Read) -> io::Result<Vec<u8>> {
    let mut prefix = [0; 4];
    reader.read_exact(&mut prefix)?;
    let size = u32::from_ne_bytes(prefix) as usize;
    if !(1..=MAX_FRAME_BYTES).contains(&size) {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut frame = vec![0; size];
    reader.read_exact(&mut frame)?;
    Ok(frame)
}

fn write_frame(writer: &mut impl Write, response: &impl Serialize) -> io::Result<()> {
    let bytes = serde_json::to_vec(response).map_err(io::Error::other)?;
    writer.write_all(&(bytes.len() as u32).to_ne_bytes())?;
    writer.write_all(&bytes)?;
    writer.flush()
}

fn inspect_text(text: &str, delay: Duration) -> Outcome {
    if text.len() > MAX_INPUT_BYTES {
        return Outcome::Error {
            code: "input_too_large",
        };
    }
    if !delay.is_zero() {
        thread::sleep(delay);
    }
    match inspect(text) {
        Ok(decision) => Outcome::Ok {
            action: action_name(decision.action),
        },
        Err(InspectionError::InputTooLarge) => Outcome::Error {
            code: "input_too_large",
        },
        Err(InspectionError::RedactionVerificationFailed) => Outcome::Error {
            code: "inspection_error",
        },
    }
}

fn valid_id(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
}

fn respond(reader: &mut impl Read, writer: &mut impl Write, delay: Duration) -> io::Result<()> {
    let frame = read_frame(reader)?;
    let request = serde_json::from_slice::<Request>(&frame).ok();
    let id = request
        .as_ref()
        .filter(|request| valid_id(&request.id))
        .map(|request| request.id.as_str());
    let outcome = match request.as_ref() {
        Some(request) if id.is_some() && request.kind == "inspect" => {
            if request.version != VERSION {
                Outcome::Error {
                    code: "unsupported_version",
                }
            } else {
                inspect_text(&request.text, delay)
            }
        }
        _ => Outcome::Error {
            code: "invalid_message",
        },
    };
    write_frame(
        writer,
        &Response {
            version: VERSION,
            id,
            outcome,
        },
    )
}

fn main() -> ExitCode {
    let (respond, delay_env): (fn(_, _, _) -> _, _) = match env::args().nth(1).as_deref() {
        Some(ALLOWED_ORIGIN) => (respond, "VEILOX_STAGE1B_DELAY_MS"),
        Some(stage2::ORIGIN) => (stage2::respond, "VEILOX_STAGE2_DELAY_MS"),
        _ => {
            eprintln!("VEILOX native host rejected the calling extension.");
            return ExitCode::FAILURE;
        }
    };
    let delay = env::var(delay_env)
        .ok()
        .and_then(|value| value.parse::<u64>().ok())
        .filter(|delay| *delay <= 1000)
        .unwrap_or(0);

    match respond(
        &mut io::stdin().lock(),
        &mut io::stdout().lock(),
        Duration::from_millis(delay),
    ) {
        Ok(()) => ExitCode::SUCCESS,
        Err(_) => {
            eprintln!("VEILOX native host could not complete a frame.");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn exchange(request: Value) -> Value {
        let body = serde_json::to_vec(&request).unwrap();
        let mut input = (body.len() as u32).to_ne_bytes().to_vec();
        input.extend(body);
        let mut output = Vec::new();
        respond(&mut input.as_slice(), &mut output, Duration::ZERO).unwrap();
        let body = read_frame(&mut output.as_slice()).unwrap();
        serde_json::from_slice(&body).unwrap()
    }

    #[test]
    fn returns_only_the_correlated_action_for_each_core_decision() {
        for (text, action) in [
            ("Summarize this build log", "allow"),
            ("TOKEN=stage1b-synthetic-token", "block"),
            ("Contact demo@example.com", "redact"),
        ] {
            let result =
                exchange(json!({"version":1,"kind":"inspect","id":"attempt-1","text":text}));
            assert_eq!(
                result,
                json!({"version":1,"id":"attempt-1","status":"ok","action":action})
            );
        }
    }

    #[test]
    fn rejects_schema_version_and_text_errors_without_returning_input() {
        for (request, id, code) in [
            (
                json!({"version":2,"kind":"inspect","id":"a","text":"clean"}),
                json!("a"),
                "unsupported_version",
            ),
            (
                json!({"version":1,"kind":"inspect","id":"bad id","text":"clean"}),
                Value::Null,
                "invalid_message",
            ),
            (
                json!({"version":1,"kind":"inspect","id":"a","text":"clean","extra":1}),
                Value::Null,
                "invalid_message",
            ),
            (
                json!({"version":1,"kind":"inspect","id":"a","text":"é".repeat(MAX_INPUT_BYTES / 2 + 1)}),
                json!("a"),
                "input_too_large",
            ),
        ] {
            assert_eq!(
                exchange(request),
                json!({"version":1,"id":id,"status":"error","code":code})
            );
        }
    }

    #[test]
    fn rejects_bad_lengths_and_truncated_frames() {
        for size in [0, MAX_FRAME_BYTES + 1] {
            let encoded = (size as u32).to_ne_bytes();
            assert_eq!(
                read_frame(&mut encoded.as_slice()).unwrap_err().kind(),
                io::ErrorKind::InvalidData
            );
        }
        let truncated = [1_u8, 0];
        assert_eq!(
            read_frame(&mut truncated.as_slice()).unwrap_err().kind(),
            io::ErrorKind::UnexpectedEof
        );
        let prefix = 7_u32.to_ne_bytes();
        assert_eq!(
            read_frame(&mut prefix.as_slice()).unwrap_err().kind(),
            io::ErrorKind::UnexpectedEof
        );
    }
}
