# Stage 3 desktop management

Stage 3 is in progress. The [concept brief](../concepts_brief.md#implementation-plan) defines the acceptance criteria.

## Core policy

The first slice adds `Policy::from_json` and `inspect_with_policy`. Policy schema 1 requires one JSON object with exactly one unsigned 32-bit `schemaVersion` and one string `emailAction`. Actions are the case-sensitive strings `redact` and `block`. The parser rejects unknown fields and checks the 4096-byte UTF-8 limit first. Malformed or out-of-range versions are invalid documents. A valid version other than 1 in an otherwise structurally readable object is unsupported. Policy errors omit the input.

`inspect` still applies the built-in `Policy::default()`, which the [example policy](../policies/default.json) mirrors. Either policy allows drafts with no findings and blocks recognized credentials, even when the email rule matches too. The desktop, CLI and Native Messaging pilot still use the built-in default. Run `cargo test --locked -p veilox-core --test policy` for policy validation, precedence and placeholder behavior.

Two fresh EGM Goldfish reviewers identified non-object JSON and non-string actions that the first parser accepted. The Core now rejects both, with regression cases covering arrays, tagged objects and duplicate fields. Fresh follow-up review confirmed the parser contract. Workspace Rust tests, formatting, Clippy and all 27 Stage 2 browser fixture checks passed after the corrections.

## Storage and consumer design

- Desktop owns settings updates and history purge. A small shared Rust storage crate gives desktop and the native host a single per-user SQLite database. Store a typed policy, a monotonic policy revision, and a separate database schema version. Initialize defaults only for a fresh database. Reject unsupported schema versions without rewriting them.
- Use transactions for initialization, revision-checked settings updates and purge. Validate policy before writing. On validation failure, a stale writer, or a failed transaction, retain the last committed version. Test reopen, concurrent settings writers and preservation of a newer database.
- History entries contain a timestamp, source enum, decision enum, finding count and policy revision. Bound the retained entries. Purge advances a generation and removes entries in one transaction so an inspection that began before purge cannot repopulate it.
- A future host handshake reports the active revision separately from protocol version. The host checks a browser attempt against that revision and verifies the revision again before issuing the decision. A mismatch holds the draft and requires a new attempt. The test fixture must verify zero submissions after a policy update during inspection.

### SQLite storage

The `veilox-store` crate opens `VEILOX/settings.sqlite3` in the OS local per-user data directory. Initialization applies migration 1 and sets the SQLite application ID and schema version in the same transaction. The store refuses to initialize a populated unversioned database, a foreign database or a newer schema. A failed update leaves the committed settings intact. Concurrent callers submit the policy revision they read so a newer change cannot be overwritten silently.

The schema records decision metadata with typed source and action, counts, policy revision, and a Unix timestamp in seconds. It keeps up to 1000 records and returns the latest 100. Purge uses SQLite secure deletion and a generation check so decisions that began before purge cannot restore old history. The tests use temporary databases and check restart, stale writers, retention and preservation of a foreign or newer database. Run `cargo test --locked -p veilox-store`.

Consumers take an immutable snapshot bound to the database's logical identity before inspection. Recording a result checks that identity, policy revision, and typed policy first and returns `StaleRevision` on mismatch. When only the history generation changed, recording succeeds without writing a row. Purge changes the generation and leaves the policy revision intact. Saving an identical policy retains its revision. Data operations confirm schema compatibility in their transactions, including when a database has been upgraded since the connection opened. Records are ordered by most recent insertion. A SQLite lock that cannot be obtained within 200 ms is reported as storage unavailable.

Goldfish findings led to transaction-time compatibility checks, immutable snapshots bound to a logical database, and tests for concurrent writers, rollback and newer schemas. The ten storage tests and workspace Clippy passed.

## Remaining acceptance criteria

- Connect validated policy to desktop onboarding, the editor, Playground and the Chrome host. Preserve the pilot deadline and draft integrity checks on both Send paths.
- Expose local history and purge through the desktop, and verify real entry points never write draft or replacement text.
- Specify the actor, validity and redaction rules before enabling Approval. It is optional in the brief.
- Review the complete Stage 3 workflow and preserve regression evidence before starting Stage 4.
