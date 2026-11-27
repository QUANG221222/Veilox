mod credential;

use regex::Regex;
use std::{ops::Range, sync::LazyLock};

pub(super) static EMAIL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r"[\p{L}\p{M}\p{N}_%+-]+(?:\.[\p{L}\p{M}\p{N}_%+-]+)*@",
        r"(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}\b"
    ))
    .expect("built-in email pattern must compile")
});

static PRIVATE_KEY_HEADER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"-----BEGIN (?:(?:RSA|EC|DSA|OPENSSH|ENCRYPTED) )?PRIVATE KEY-----")
        .expect("built-in private key pattern must compile")
});

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum RuleId {
    Email,
    PrivateKeyHeader,
    ApiKeyAssignment,
    TokenAssignment,
    BearerAuthorization,
    PasswordAssignment,
}

impl RuleId {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Email => "pii.email",
            Self::PrivateKeyHeader => "credential.private_key_header",
            Self::ApiKeyAssignment => "credential.api_key_assignment",
            Self::TokenAssignment => "credential.token_assignment",
            Self::BearerAuthorization => "credential.bearer_authorization",
            Self::PasswordAssignment => "credential.password_assignment",
        }
    }
}

/// A rule match in the original input, with a half-open UTF-8 byte range.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Finding {
    pub rule_id: RuleId,
    pub range: Range<usize>,
}

pub(super) fn detect(text: &str) -> Vec<Finding> {
    let mut findings = Vec::new();
    for (pattern, rule_id) in [
        (&*EMAIL, RuleId::Email),
        (&*PRIVATE_KEY_HEADER, RuleId::PrivateKeyHeader),
    ] {
        findings.extend(pattern.find_iter(text).map(|match_| Finding {
            rule_id,
            range: match_.range(),
        }));
    }
    credential::detect(text, &mut findings);
    findings
        .sort_unstable_by_key(|finding| (finding.range.start, finding.range.end, finding.rule_id));
    findings.dedup();
    findings
}
