use crate::detectors::EMAIL;
use std::borrow::Cow;

const EMAIL_REPLACEMENT: &str = "[REDACTED_EMAIL]";

pub(super) fn redact_emails(text: &str) -> Cow<'_, str> {
    EMAIL.replace_all(text, EMAIL_REPLACEMENT)
}
