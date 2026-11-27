use regex::Regex;
use std::sync::LazyLock;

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

pub(super) struct Findings {
    pub(super) email_count: usize,
    pub(super) private_key_count: usize,
}

pub(super) fn detect(text: &str) -> Findings {
    Findings {
        email_count: EMAIL.find_iter(text).count(),
        private_key_count: PRIVATE_KEY_HEADER.find_iter(text).count(),
    }
}

pub(super) fn has_findings(text: &str) -> bool {
    EMAIL.is_match(text) || PRIVATE_KEY_HEADER.is_match(text)
}
