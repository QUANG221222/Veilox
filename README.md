# VEILOX

VEILOX is a local-first security harness for developers who paste logs or `.env` text into AI chat while debugging. This version includes a React desktop app, a Rust inspection library and a terminal tool. Core detects common email addresses, recognized private key headers and credentials in supported log and dotenv fields.

## What works today

| Input | Decision | Result |
| --- | --- | --- |
| Text with no match | Allow | The original text stays with the caller. |
| A recognized email address | Redact | Core replaces it with `[REDACTED_EMAIL]` and checks the result again. |
| A recognized API key, token, password or private key header | Block | Core returns the blocking decision with no replacement text. |

Checks run on the machine and accept up to 64 KiB of UTF-8 text. The CLI prints the decision and finding count. It does not echo the original or redacted text. An Allow result means the current rules found no match.

The next milestone verifies supported ChatGPT Web Send paths in Chrome. The desktop Playground can inspect text through Rust Core. Browser enforcement, configurable policy and persistent desktop history are planned. See the [concept brief](concepts_brief.md) for the roadmap.

### Credential rules for logs and dotenv text

Core checks named credential fields in dotenv assignments, logfmt and quoted JSON log fields. Examples include `API_KEY`, fields ending in `_API_KEY`, `ACCESS_TOKEN`, `DB_PASSWORD`, and `Authorization: Bearer …`. Empty values, recognized environment references, masks such as `***`, and exact placeholders such as `YOUR_API_KEY` or `changeme` are skipped by the credential rules. Existing email and private key rules also run over the input.

Use the [log](fixtures/logs/cases.json) and [dotenv](fixtures/dotenv/cases.json) synthetic examples to see the current matching boundaries. The rules cover named fields and supported headers. Unlabeled values and nested or multiline quoted credentials are outside this coverage.

```bash
cargo test --locked -p veilox-core --test credential_corpus
```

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

## Desktop app

The React, TypeScript, Tailwind CSS and Vite sources are in [apps/desktop/frontend/](apps/desktop/frontend/). The Tauri and Rust integration is in [apps/desktop/](apps/desktop/). The desktop uses typed local Tauri commands and shares the same Rust Core as the CLI.

Install Node.js 20.19+ in the 20.x line or 22.12+, pnpm 10 and a current stable Rust toolchain from [rustup](https://rustup.rs/). The desktop launcher checks Cargo on PATH and in the rustup install location. If a Git Bash terminal was already open during installation, reopen it to run Cargo directly. On Windows, install the MSVC build tools, Windows SDK and WebView2. The desktop integration was built on Windows with Rust 1.100.0.

### Run the desktop app from Git Bash on Windows

Open Git Bash in the repository root, where the top-level `package.json` and `pnpm-workspace.yaml` are located. Install dependencies once, then start the desktop app:

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

Wait for the VEILOX window to open. Closing the window ends the dev session and frees the local Vite port (1420).

Use `pnpm start` from the root to open an existing desktop build. Use `pnpm build:frontend` to type-check and build just the frontend. Launch the desktop runtime to use the Playground. Load the built-in synthetic sample and inspect it to see the email replacement. Drafts and results stay in memory during the session.

Use `pnpm build` for a release build, or `pnpm build --debug --no-bundle -- --locked` for a Windows debug executable. The executable is generated at `apps/desktop/src-tauri/target/debug/veilox-desktop.exe`.

## Repository layout

This is the current layout and the target layout for the MVP. A `[planned]` label applies to the whole branch below it. Add a folder when its first implementation lands.

```text
veilox/
├── .gitignore
├── Cargo.toml                      # Rust workspace
├── Cargo.lock
├── package.json                    # Root pnpm commands
├── pnpm-workspace.yaml             # Desktop frontend membership
├── pnpm-lock.yaml                  # Shared frontend dependency lock
├── README.md
├── concepts_brief.md               # MVP scope and implementation plan
├── apps/
│   ├── crates/
│   │   ├── veilox-core/
│   │   │   ├── Cargo.toml
│   │   │   ├── src/
│   │   │   │   ├── lib.rs              # Public API
│   │   │   │   ├── harness.rs          # Validate, detect, decide, redact, verify
│   │   │   │   ├── detectors/
│   │   │   │   │   ├── mod.rs          # Findings, email and private key rules
│   │   │   │   │   └── credential.rs   # API key, token and password fields
│   │   │   │   ├── policy.rs           # Choose Allow, Redact or Block
│   │   │   │   └── redact.rs           # Replace sensitive matches
│   │   │   └── tests/
│   │   │       └── inspection.rs       # Exercise the public Core API
│   │   └── veilox-cli/
│   │       ├── Cargo.toml
│   │       └── src/main.rs             # Local inspection tool for developers
│   ├── native-host/                # [planned]
│   │   ├── src/                    # Chrome messaging, validation, call Core
│   │   ├── manifests/              # Native host registration templates
│   │   └── tests/                  # Message framing and version compatibility
│   ├── extension/                  # [planned]
│   │   ├── src/adapters/           # ChatGPT Web Send handling
│   │   ├── src/background/         # Connect to native host and track attempts
│   │   └── src/ui/                 # Protection status and decision messages
│   └── desktop/
│       ├── frontend/               # React, Tailwind CSS, Vite and pnpm
│       │   ├── src/                # Overview, Playground and typed Tauri calls
│       │   └── package.json
│       ├── tauri.mjs               # Connects the two build directories
│       └── src-tauri/              # Tauri config and Rust commands
├── protocol/                       # [planned] Shared versioned message schemas
├── policies/                       # [planned] Default policy for configurable release
├── fixtures/                       # Synthetic inputs for repeatable tests
│   ├── logs/
│   ├── dotenv/
│   └── browser/                    # [planned] Controlled composer and receiver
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

For the current inspection path, read [CLI main](apps/crates/veilox-cli/src/main.rs), [Core harness](apps/crates/veilox-core/src/harness.rs), then [inspection tests](apps/crates/veilox-core/tests/inspection.rs). In the planned browser path, the Chrome adapter holds Send, the native host calls the same Core harness, and the adapter applies the decision to that Send attempt. See [the concept brief](concepts_brief.md) for milestones.

## Verify changes

```text
cargo fmt --all --check
cargo clippy --locked --workspace --all-targets -- -D warnings
cargo test --locked --workspace
```
