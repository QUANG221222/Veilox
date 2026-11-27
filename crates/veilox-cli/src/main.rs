use std::env;
use std::io::{self, Read, Write};
use std::process::ExitCode;
use veilox_core::{Action, MAX_INPUT_BYTES, inspect};

const USAGE: &str = "Usage: veilox inspect < input.txt   (expects UTF-8 on stdin)";

fn main() -> ExitCode {
    let mut args = env::args_os().skip(1);
    if !matches!(args.next(), Some(command) if command == "inspect") || args.next().is_some() {
        eprintln!("{USAGE}");
        return ExitCode::from(1);
    }

    match inspect_stdin() {
        Ok(code) => code,
        Err(message) => {
            eprintln!("Inspection failed: {message}");
            ExitCode::from(1)
        }
    }
}

fn inspect_stdin() -> Result<ExitCode, String> {
    let mut input = Vec::new();
    io::stdin()
        .lock()
        .take((MAX_INPUT_BYTES + 1) as u64)
        .read_to_end(&mut input)
        .map_err(|_| "could not read standard input")?;

    if input.len() > MAX_INPUT_BYTES {
        return Err(format!("input exceeds {MAX_INPUT_BYTES} bytes"));
    }
    let text = std::str::from_utf8(&input).map_err(|_| "input is not UTF-8")?;
    let decision = inspect(text).map_err(|error| error.to_string())?;

    let action = match decision.action {
        Action::Allow => "allow",
        Action::Redact => "redact",
        Action::Block => "block",
    };
    let mut stdout = io::stdout().lock();
    writeln!(
        stdout,
        "action={action} findings={}",
        decision.finding_count
    )
    .and_then(|_| stdout.flush())
    .map_err(|_| "could not write the decision")?;

    Ok(match decision.action {
        Action::Allow | Action::Redact => ExitCode::SUCCESS,
        Action::Block => ExitCode::from(2),
    })
}
