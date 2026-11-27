use veilox_core::{Action, InspectionError, MAX_INPUT_BYTES, inspect};

#[test]
fn allows_plain_text_without_echoing_it() {
    let decision = inspect("Tóm tắt nội dung cuộc họp").unwrap();
    assert_eq!(decision.action, Action::Allow);
    assert_eq!(decision.finding_count, 0);
    assert!(decision.sanitized_text.is_none());
}

#[test]
fn redacts_multiple_addresses_without_changing_surrounding_utf8() {
    let decision = inspect("Gửi tới +demo@example.com và đức@example.org.").unwrap();
    assert_eq!(decision.action, Action::Redact);
    assert_eq!(decision.finding_count, 2);
    assert_eq!(
        decision.sanitized_text.as_deref(),
        Some("Gửi tới [REDACTED_EMAIL] và [REDACTED_EMAIL].")
    );
}

#[test]
fn blocks_private_key_marker_even_when_an_email_is_present() {
    let text = "demo@example.com\n-----BEGIN OPENSSH PRIVATE KEY-----\nTEST-FIXTURE";
    let decision = inspect(text).unwrap();
    assert_eq!(decision.action, Action::Block);
    assert_eq!(decision.finding_count, 2);
    assert!(decision.sanitized_text.is_none());
}

#[test]
fn enforces_the_byte_limit() {
    let text = "é".repeat(MAX_INPUT_BYTES / 2);
    assert_eq!(inspect(&text).unwrap().action, Action::Allow);
    assert!(matches!(
        inspect(&(text + "a")),
        Err(InspectionError::InputTooLarge)
    ));
}

#[test]
fn fails_verification_when_redaction_would_exceed_the_limit() {
    let text = " ".repeat(MAX_INPUT_BYTES - "a@b.co".len()) + "a@b.co";
    assert!(matches!(
        inspect(&text),
        Err(InspectionError::RedactionVerificationFailed)
    ));
}
