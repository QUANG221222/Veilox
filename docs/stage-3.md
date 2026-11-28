# Stage 3 desktop management

Stage 3 delivers shared policy and local metadata history on Windows. The [concept brief](../concepts_brief.md#implementation-plan) defines the scope. The Core and SQLite slices landed in `07548f3` and `60acf9d`.

## Core policy

The first slice adds `Policy::from_json` and `inspect_with_policy`. Policy schema 1 requires one JSON object with exactly one unsigned 32-bit `schemaVersion` and one string `emailAction`. Actions are the case-sensitive strings `redact` and `block`. The parser rejects unknown fields and checks the 4096-byte UTF-8 limit first. Malformed or out-of-range versions are invalid documents. A valid version other than 1 in an otherwise structurally readable object is unsupported. Policy errors omit the input.

`inspect` still applies the built-in `Policy::default()`, which the [example policy](../policies/default.json) mirrors. Either policy allows drafts with no findings and blocks recognized credentials, even when the email rule matches too. The CLI uses the built-in default. Run `cargo test --locked -p veilox-core --test policy` for policy validation, precedence and placeholder behavior.

Two fresh EGM Goldfish reviewers identified non-object JSON and non-string actions that the first parser accepted. The Core now rejects both, with regression cases covering arrays, tagged objects and duplicate fields. Fresh follow-up review confirmed the parser contract. Workspace Rust tests, formatting, Clippy and all 27 Stage 2 browser fixture checks passed after the corrections.

## Storage and consumer design

- Desktop owns settings updates and history purge. A small shared Rust storage crate gives desktop and the native host a single per-user SQLite database. Store a typed policy, a monotonic policy revision, and a separate database schema version. Initialize defaults only for a fresh database. Reject unsupported schema versions without rewriting them.
- Use transactions for initialization, revision-checked settings updates and purge. Validate policy before writing. On validation failure, a stale writer, or a failed transaction, retain the last committed version. Test reopen, concurrent settings writers and preservation of a newer database.
- History entries contain a timestamp, source enum, decision enum, finding count and policy revision. Bound the retained entries. Purge advances a generation and removes entries in one transaction so an inspection that began before purge cannot repopulate it.
- The host handshake reports the active revision separately from protocol version. The host checks a browser attempt against that revision and verifies the revision again before issuing the decision. A mismatch holds the draft and requires a new attempt.

### SQLite storage

The `veilox-store` crate opens `VEILOX/settings.sqlite3` in the OS local per-user data directory. Initialization applies migration 1 and sets the SQLite application ID and schema version in the same transaction. The store refuses to initialize a populated unversioned database, a foreign database or a newer schema. A failed update leaves the committed settings intact. Concurrent callers submit the policy revision they read so a newer change cannot be overwritten silently.

The schema records decision metadata with typed source and action, counts, policy revision, and a Unix timestamp in seconds. It keeps up to 1000 records and returns the latest 100. Purge uses SQLite secure deletion and a generation check so decisions that began before purge cannot restore old history. The tests use temporary databases and check restart, stale writers, retention and preservation of a foreign or newer database. Run `cargo test --locked -p veilox-store`.

Consumers take an immutable snapshot bound to the database's logical identity before inspection. Recording a result checks that identity, policy revision, and typed policy first and returns `StaleRevision` on mismatch. When only the history generation changed, recording succeeds without writing a row. Purge changes the generation and leaves the policy revision intact. Saving an identical policy retains its revision. Data operations confirm schema compatibility in their transactions, including when a database has been upgraded since the connection opened. Records are ordered by most recent insertion. A SQLite lock that cannot be obtained within 200 ms is reported as storage unavailable.

Goldfish findings led to transaction-time compatibility checks, immutable snapshots bound to a logical database, and tests for concurrent writers, rollback and newer schemas. The ten storage tests and workspace Clippy passed.

### Desktop management

Open **Management** in the desktop app to select the email action, save it, and review Desktop and Chrome decision metadata. Reopening Management or clicking **Refresh** reads current settings and recent history. Each history row states the revision used by that decision. Saving a stale revision reports a conflict and offers refresh. **Clear history** asks for confirmation before purging. The command capability is limited to the desktop's main window. The Playground test checks the policy decision and the resulting typed metadata.

`pnpm build:frontend`, Tauri checks and the Playground Rust test passed. A Chromium smoke test with mocked Tauri IPC exercised policy save and reopening, clear-history confirmation and the 540 px layout. Navigation stays on Management while a save or purge is pending so the acknowledgement remains visible.

### Chrome integration

Native Messaging protocol 3 uses the same SQLite policy and metadata history as desktop. The host rejects a stale policy snapshot before or after inspection. Before releasing Allow, the extension asks for the current revision again within the shared deadline. The [protocol](../protocol/native-messaging.md#stage-3-shared-policy) documents the commit boundary and upgrade behavior. The CLI and the Stage 1B fixture still use the built-in policy.

### Windows integration evidence

Build the scanner with `cargo build --locked -p veilox-native-host`, build the debug desktop with `pnpm build --debug --no-bundle -- --locked`, then run `pnpm run test:stage-3`. The fixture uses real Tauri/WebView2 commands and a copy of the extension with a loopback match and fixture host alias. It checks both Send paths when the policy changes before inspection finishes or after the native decision, retry under the current policy, the configured email action, and delayed release. The renderer-delay case checks the full route's zero-POST result. It does not isolate which deadline check wins when multiple checks can expire. The desktop path opens the setup guide and checks the saved non-default policy and purged history after restart. Synthetic markers are checked against the temporary SQLite database, browser and desktop diagnostics, and direct native process output.

The real Windows `pnpm chatgpt:setup` registration was verified in a fresh browser profile. Protocol 3 became ready and rejected a version 2 request. A live ChatGPT guest smoke test with protocol 3 showed one clean turn and one response per path. The synthetic key stayed in the composer on each path. Both live checks use visible UI evidence. The fixture checks exact POST counts and submitted draft text.

All 41 browser receiver checks passed on Windows, along with the real desktop restart and diagnostics checks, 15 Stage 1B regression checks, Rust tests and Clippy. Fresh Goldfish findings led to controlled policy checkpoints, stale navigation handling, the content-side deadline, accurate setup and Block wording, and direct checks for diagnostic markers.

Approval stays outside this implementation because it is optional in the brief and needs a defined actor, validity and redaction contract. Signed-in layouts, installer bundles and macOS runtime checks are tracked as release-candidate evidence.
