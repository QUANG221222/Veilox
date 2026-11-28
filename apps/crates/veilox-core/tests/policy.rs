use veilox_core::{Action, Policy, PolicyError, inspect_with_policy};

const EXAMPLE: &str = include_str!("../../../../policies/default.json");
const BLOCK_EMAIL: &str = r#"{"schemaVersion":1,"emailAction":"block"}"#;

#[test]
fn configurable_email_action_preserves_credential_blocks() {
    let default = Policy::from_json(EXAMPLE).unwrap();
    assert_eq!(default, Policy::default());
    let strict = Policy::from_json(BLOCK_EMAIL).unwrap();

    let email = "Contact qa@example.com";
    let redacted = inspect_with_policy(email, &default).unwrap();
    assert_eq!(redacted.action, Action::Redact);
    assert_eq!(
        redacted.sanitized_text.as_deref(),
        Some("Contact [REDACTED_EMAIL]")
    );
    let blocked = inspect_with_policy(email, &strict).unwrap();
    assert_eq!(blocked.action, Action::Block);
    assert!(blocked.sanitized_text.is_none());

    for policy in [default, strict] {
        assert_eq!(
            inspect_with_policy(
                "Contact qa@example.com\nAPI_KEY=fixture-stage3-key",
                &policy
            )
            .unwrap()
            .action,
            Action::Block,
        );
        assert_eq!(
            inspect_with_policy("APP_ENV=staging\nAPI_KEY=YOUR_API_KEY", &policy)
                .unwrap()
                .action,
            Action::Allow,
        );
    }
}

#[test]
fn rejects_unsupported_and_invalid_policies() {
    assert_eq!(
        Policy::from_json(r#"{"schemaVersion":2,"emailAction":"redact"}"#),
        Err(PolicyError::UnsupportedSchema),
    );
    for text in [
        r#"[1,"redact"]"#,
        r#"{"schemaVersion":1,"emailAction":{"redact":null}}"#,
        r#"{"schemaVersion":1,"emailAction":"allow"}"#,
        r#"{"schemaVersion":1}"#,
        r#"{"schemaVersion":1,"emailAction":"block","credentialAction":"allow"}"#,
        r#"{"schemaVersion":1,"emailAction":"redact","emailAction":"block"}"#,
        "fixture-do-not-echo",
    ] {
        let error = Policy::from_json(text).unwrap_err();
        assert_eq!(error, PolicyError::InvalidDocument);
        assert!(!error.to_string().contains(text));
    }
    assert_eq!(
        Policy::from_json(&"é".repeat(2049)),
        Err(PolicyError::TooLarge),
    );
}
