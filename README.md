# VEILOX

VEILOX is a local-first security harness for developers who paste logs or `.env` text into AI chat while debugging. This foundation build provides a Rust inspection library and a terminal tool. Its first rules detect common email addresses and recognized PEM or OpenSSH private key headers.

## What works today

| Input | Decision | Result |
| --- | --- | --- |
| Text with no match | Allow | The original text stays with the caller. |
| A recognized email address | Redact | Core replaces it with `[REDACTED_EMAIL]` and checks the result again. |
| A recognized private key header | Block | Core returns the blocking decision with no replacement text. |

Checks run on the machine and accept up to 64 KiB of UTF-8 text. The CLI prints the decision and finding count. It does not echo the original or redacted text. An Allow result means the current rules found no match.

The next milestone adds API key, token and password rules and verifies supported ChatGPT Web Send paths in Chrome. Browser enforcement, configurable policy and the desktop app are planned. See the [concept brief](concepts_brief.md) for the roadmap.

## Quick start

The workspace declares Rust 1.85 as its minimum. On Windows, install the MSVC build tools and Windows SDK.

```powershell
git clone https://github.com/QUANG221222/Veilox.git
cd Veilox
'Please contact demo@example.com' | cargo run --locked -q -p veilox-cli -- inspect
```

Expected output:

```text
action=redact findings=1
```

Exit code `0` means Allow or Redact, `2` means Block, and `1` means input or inspection error. Use synthetic input for examples and tests.

## Repository layout

This is the target layout for the MVP. A `[planned]` label applies to the whole branch below it. Add a folder when its first implementation lands.

```text
veilox/
├── .gitignore
├── Cargo.toml                      # Rust workspace
├── Cargo.lock
├── README.md
├── concepts_brief.md               # MVP scope and implementation plan
├── crates/
│   ├── veilox-core/
│   │   ├── Cargo.toml
│   │   ├── src/
│   │   │   ├── lib.rs              # Public API
│   │   │   ├── harness.rs          # Validate, detect, decide, redact, verify
│   │   │   ├── detectors/
│   │   │   │   ├── mod.rs          # Current email and private-key header rules
│   │   │   │   ├── api_key.rs       # [planned]
│   │   │   │   ├── token.rs         # [planned]
│   │   │   │   └── password.rs      # [planned]
│   │   │   ├── policy.rs           # Choose Allow, Redact or Block
│   │   │   └── redact.rs           # Replace sensitive matches
│   │   └── tests/
│   │       └── inspection.rs       # Exercise the public Core API
│   └── veilox-cli/
│       ├── Cargo.toml
│       └── src/main.rs             # Local inspection tool for developers
├── apps/                           # [planned] Product entry points
│   ├── native-host/
│   │   ├── src/                    # Chrome messaging, validation, call Core
│   │   ├── manifests/              # Native host registration templates
│   │   └── tests/                  # Message framing and version compatibility
│   ├── extension/
│   │   ├── src/adapters/           # ChatGPT Web Send handling
│   │   ├── src/background/         # Connect to native host and track attempts
│   │   └── src/ui/                 # Protection status and decision messages
│   └── desktop/
│       ├── src/                    # Desktop screens and controls
│       └── src-tauri/              # Rust commands and local SQLite migrations
├── protocol/                       # [planned] Shared versioned message schemas
├── policies/                       # [planned] Default policy for configurable release
├── fixtures/                       # [planned] Synthetic inputs for repeatable tests
│   ├── logs/
│   ├── dotenv/
│   └── browser/                    # Controlled composer and receiver
├── tests/                          # [planned] Cross-component tests
│   └── e2e/                        # Verify what actually reaches the receiver
├── benchmarks/                     # [planned] Detection accuracy and latency runs
├── tools/                          # [planned] Maintainer-only repository utilities
│   ├── fixture-generation/         # Generate synthetic datasets
│   └── dev-install/                # Install and remove local test builds
├── docs/                           # [planned] Architecture, setup and design decisions
└── .github/workflows/              # [planned] Automated GitHub build and test
```

The CLI is a Rust workspace executable that developers can run to inspect text. The `tools/` folder is for maintaining this repository. Component tests live with their crate or app. Cross-component Chrome tests live in `tests/e2e/`, and reusable synthetic inputs live in `fixtures/`.

For the current inspection path, read [CLI main](crates/veilox-cli/src/main.rs), [Core harness](crates/veilox-core/src/harness.rs), then [inspection tests](crates/veilox-core/tests/inspection.rs). In the planned browser path, the Chrome adapter holds Send, the native host calls the same Core harness, and the adapter applies the decision to that Send attempt. See [the concept brief](concepts_brief.md) for milestones.

## Verify changes

```text
cargo fmt --all --check
cargo clippy --locked --workspace --all-targets -- -D warnings
cargo test --locked --workspace
```
