use super::{Finding, RuleId};
use regex::Regex;
use std::{ops::Range, sync::LazyLock};

static FIELD: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r#"(?:"(?<json>[A-Za-z_][A-Za-z0-9_-]*)"[ \t]*:"#,
        r"|\b(?<assignment>[A-Za-z_][A-Za-z0-9_-]*)[ \t]*=",
        r"|\b(?<header>(?i-u:authorization))[ \t]*:)"
    ))
    .expect("credential field pattern must compile")
});

static DOTENV_LINE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i-u)^[ \t]*(?:export[ \t]+)?[a-z_][a-z0-9_]*[ \t]*=")
        .expect("dotenv line pattern must compile")
});

static ENV_REFERENCE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^\$(?:[A-Z_][A-Z0-9_]*|\{[A-Z_][A-Z0-9_]*\})$")
        .expect("environment reference pattern must compile")
});

pub(super) fn detect(text: &str, findings: &mut Vec<Finding>) {
    let mut offset = 0;
    for raw_line in text.split_inclusive('\n') {
        let line = raw_line.trim_end_matches(['\r', '\n']);
        detect_line(line, offset, findings);
        offset += raw_line.len();
    }
}

fn detect_line(line: &str, offset: usize, findings: &mut Vec<Finding>) {
    if line.trim_start().starts_with('#') {
        return;
    }

    let dotenv = DOTENV_LINE.is_match(line);
    let mut consumed = 0;
    for field in FIELD.captures_iter(line) {
        let prefix = field.get(0).expect("field capture has a full match");
        if prefix.start() < consumed {
            continue;
        }
        if dotenv && line[consumed..prefix.start()].contains('#') {
            break;
        }

        let json = field.name("json");
        let key = json
            .or_else(|| field.name("assignment"))
            .or_else(|| field.name("header"))
            .expect("field capture has a name");
        let rule = assignment_rule(key.as_str());
        let bearer = rule == Some(RuleId::BearerAuthorization);

        let value = line[prefix.end()..].trim_start_matches([' ', '\t']);
        let start = line.len() - value.len();
        if value.is_empty() || (dotenv && value.starts_with('#')) {
            break;
        }
        if json.is_some() && !value.starts_with('"') {
            consumed = start + word_end(value, dotenv);
            continue;
        }
        if start > prefix.end() && starts_with_another_assignment(value) {
            // A blank logfmt field can be followed by another field on the same line.
            consumed = start;
            continue;
        }

        let quote = value
            .as_bytes()
            .first()
            .copied()
            .filter(|byte| matches!(byte, b'\'' | b'"'));
        let (range, length) = if let Some(quote) = quote {
            let Some(end) = closing_quote(value, quote) else {
                break;
            };
            (1..end, end + 1)
        } else {
            let end = if bearer {
                bearer_range(value, dotenv)
                    .map_or_else(|| word_end(value, dotenv), |token| token.end)
            } else {
                word_end(value, dotenv)
            };
            (0..end, end)
        };
        consumed = start + length;

        let Some(rule_id) = rule else {
            continue;
        };
        let range = if bearer {
            let Some(token) = bearer_range(&value[range.clone()], quote.is_none() && dotenv) else {
                continue;
            };
            range.start + token.start..range.start + token.end
        } else {
            range
        };

        if !is_placeholder(&value[range.clone()], quote == Some(b'\'')) {
            findings.push(Finding {
                rule_id,
                range: offset + start + range.start..offset + start + range.end,
            });
        }
    }
}

fn assignment_rule(key: &str) -> Option<RuleId> {
    match key.to_ascii_lowercase().as_str() {
        "api_key" | "api-key" => Some(RuleId::ApiKeyAssignment),
        "token" | "api_token" | "access_token" | "auth_token" | "bearer_token"
        | "refresh_token" | "session_token" | "github_token" => Some(RuleId::TokenAssignment),
        "authorization" => Some(RuleId::BearerAuthorization),
        "password" | "db_password" | "database_password" | "app_password" | "redis_password"
        | "pgpassword" | "mysql_pwd" => Some(RuleId::PasswordAssignment),
        field if field.ends_with("_api_key") && field.len() > "_api_key".len() => {
            Some(RuleId::ApiKeyAssignment)
        }
        _ => None,
    }
}

fn starts_with_another_assignment(value: &str) -> bool {
    value
        .split_ascii_whitespace()
        .next()
        .and_then(|word| word.split_once('='))
        .is_some_and(|(key, _)| assignment_rule(key).is_some())
}

fn closing_quote(value: &str, quote: u8) -> Option<usize> {
    let mut escaped = false;
    for (index, byte) in value.bytes().enumerate().skip(1) {
        if escaped {
            escaped = false;
        } else if byte == b'\\' {
            escaped = true;
        } else if byte == quote {
            return Some(index);
        }
    }
    None
}

fn word_end(value: &str, dotenv: bool) -> usize {
    value
        .find(|character: char| {
            character.is_whitespace()
                || (dotenv && character == '#')
                || matches!(character, ',' | ';' | '"' | '\'')
        })
        .unwrap_or(value.len())
}

fn bearer_range(value: &str, dotenv: bool) -> Option<Range<usize>> {
    let trimmed = value.trim_start_matches([' ', '\t']);
    let (scheme, rest) = trimmed.split_once([' ', '\t'])?;
    if !scheme.eq_ignore_ascii_case("bearer") {
        return None;
    }
    let token = rest.trim_start_matches([' ', '\t']);
    let start = value.len() - token.len();
    let length = word_end(token, dotenv);
    (length != 0 && !token.starts_with('#')).then_some(start..start + length)
}

fn is_placeholder(value: &str, single_quoted: bool) -> bool {
    let trimmed = value.trim();
    if trimmed.is_empty() || (!single_quoted && ENV_REFERENCE.is_match(trimmed)) {
        return true;
    }
    if trimmed.len() >= 3
        && (trimmed.bytes().all(|byte| byte == b'*')
            || trimmed.bytes().all(|byte| matches!(byte, b'x' | b'X')))
    {
        return true;
    }
    let normalized = trimmed.to_ascii_lowercase().replace('-', "_");
    let marker = normalized
        .strip_prefix('<')
        .and_then(|inner| inner.strip_suffix('>'));
    matches!(
        marker,
        Some("api_key" | "api_token" | "access_token" | "token" | "password")
    ) || matches!(
        marker.unwrap_or(&normalized),
        "null"
            | "none"
            | "changeme"
            | "change_me"
            | "replace_me"
            | "placeholder"
            | "dummy"
            | "example"
            | "redacted"
            | "masked"
            | "your_api_key"
            | "your_api_key_here"
            | "your_api_token"
            | "your_api_token_here"
            | "your_access_token"
            | "your_access_token_here"
            | "your_token"
            | "your_token_here"
            | "your_password"
            | "your_password_here"
            | "[redacted]"
            | "[redacted_email]"
    )
}
