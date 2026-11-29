# VEILOX

VEILOX is a local-first security harness for developers who paste logs or `.env` text into AI chat while debugging. This version includes a React desktop app, a Rust inspection library and a terminal tool. Core detects common email addresses, recognized private key headers and credentials in supported log and dotenv fields.

## What works today

| Input | Decision | Result |
| --- | --- | --- |
| Text with no match | Allow | The original text stays with the caller. |
| A recognized email address | Redact | Core replaces it with `[REDACTED_EMAIL]` and checks the result again. |
| A recognized API key, token, password or private key header | Block | Core returns the blocking decision with no replacement text. |

Checks run on the machine and accept up to 64 KiB of UTF-8 text. The CLI prints the decision and finding count. It does not echo the original or redacted text. An Allow result means the current rules found no match.

The desktop Playground and the Stage 2 Chrome pilot use Rust Core. The Chrome pilot holds ChatGPT text drafts at Send and Enter for local inspection. Both paths passed the local fixture and a live smoke test in a guest session. See the [concept brief](concepts_brief.md) for the roadmap.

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

Choose **Tiếng Việt** or **English** in the desktop toolbar. VEILOX remembers the selected language on this machine.

### Enable live warnings in ChatGPT Desktop on Windows

1. Open VEILOX and ChatGPT Desktop. In VEILOX, choose **Quét app khác / App monitoring** and click **Chọn ô prompt / Choose prompt field**.
2. Switch to ChatGPT Desktop, click the message composer and keep the cursor there until the **10-second** countdown ends.
3. Return to VEILOX and click **Bắt đầu quét / Start monitoring**. Switch back to the same composer.
4. In a new draft, type `Check checkout`, use **Shift+Enter** to make a new line, and type `API_KEY=fixture-desktop-test-123`. VEILOX should show **Dòng 2 / Line 2**. Delete the key line while leaving the composer focused and confirm the warning clears. Leave the draft unsent.

A Windows test in ChatGPT Desktop confirmed the line 2 warning and that it cleared after the key was removed. Monitoring pauses when the selected composer loses focus. Use **Dừng quét / Stop monitoring** to end the session. This feature gives local warnings while typing and leaves sending under the user's control.

### Monitor a VS Code Chat field

For the built-in Chat view in VS Code on Windows, run `pnpm vscode:setup` from the repository root and reload the VS Code window. This installs the local **VEILOX Chat Support** extension. It provides the accessibility default required by the chat field without editing the profile's settings file. Explicit VS Code settings take precedence, and disabling the companion removes its default. Screen reader optimized mode can affect editor features such as minimap and folding. [VS Code accessibility settings](https://code.visualstudio.com/docs/configure/accessibility/accessibility)

To build the VSIX without installing it, run `pnpm vscode:package`. The package is written to `apps/extension/vscode/veilox-chat-support.vsix`.

Use `pnpm start` from the root to open the most recently built desktop executable. Use `pnpm build:frontend` to type-check and build just the frontend. Playground inspection requires the Tauri desktop window. Paste text for any AI service, or load the built-in synthetic sample to try email redaction. Automatic Send and Enter interception is available on ChatGPT Web through the Chrome extension. Drafts and results stay in memory during the session.

Use `pnpm build` for a release build, or `pnpm build --debug --no-bundle -- --locked` for a Windows debug executable. The executable is generated at `apps/desktop/src-tauri/target/debug/veilox-desktop.exe`.

In **Playground / Quét bản nháp**, paste a draft and choose **Rewrite prompt / Viết lại prompt**. With an empty editor, **Try a rewrite example / Thử viết lại mẫu** runs a synthetic checkout example. The feature uses `qwen2.5:3b-instruct-q4_K_M` in local Ollama. Open Ollama and run `ollama pull qwen2.5:3b-instruct-q4_K_M` if the model is missing. VEILOX checks the draft and the proposed rewrite against the current Rust policy. The comparison opens when a verified rewrite is ready. **Keep original** preserves the draft, **Use rewrite** puts the proposal in the editor, and **Copy rewrite** copies it for use in any AI app. The rewrite path keeps both versions in memory and supports drafts up to 2,400 UTF-8 bytes.

The rewrite harness also checks recognized Vietnamese and English restrictions such as `chỉ lỗi lúc tải cao`, `không đổi cấu hình`, and `do not restart`. It keeps the original in the editor when a recognized clause is missing or rewritten. Review both versions for other facts and conditions. For ChatGPT Desktop and IDE chat, use **Copy rewrite** and paste the result into the target composer. Windows app monitoring provides separate warnings for a selected compatible field.

On Windows, run `pnpm test:rewrite` after building the debug executable to verify the rewrite workflow against a loopback test model.

Run `pnpm bench:rewrite` to measure local Qwen rewrites on the [synthetic prompts held out for evaluation](fixtures/prompt-rewrite/holdout.json).

Open **Management** to choose the policy for matched email addresses and review local decision history. Policy changes apply to Playground and the Chrome extension after the Stage 3 host and extension have been updated. History stores only decision metadata and can be cleared from Management. See the [Stage 3 record](docs/stage-3.md).

## Stage 1B Chrome fixture on Windows

Run from the repository root with Node.js, pnpm and Cargo available:

```bash
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
cargo build --locked -p veilox-native-host
pnpm run test:stage-1b
```

The runner starts the loopback composer and receiver on port 4178, loads the fixture extension in Playwright's Chrome for Testing profile, and temporarily registers its native host under the current Windows user. It removes its registry entries and profile and shuts down the receiver on completion. Use synthetic text in this fixture.

For both the Send button and Enter, Allow reaches the receiver exactly once with the checked draft. Block, a changed draft, and Redact held for editing give the receiver zero requests. The Stage 1B extension is scoped to its local fixture. See the [fixture protocol](protocol/native-messaging.md) and [browser test results](docs/browser-compatibility.md).

## Stage 2 pilot on ChatGPT Web

### Install on Windows or macOS

1. With Chrome, Node.js, pnpm and Rust installed, open Git Bash on Windows or Terminal on macOS. Run `pnpm chatgpt:setup` at the repository root. It builds and registers the Rust scanner for your user and prints the extension folder.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select `apps/extension/stage-2`. If the extension is already loaded, click its **Reload** icon. [Chrome extension loading guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)
3. Refresh [ChatGPT](https://chatgpt.com/) and look for **VEILOX · Sẵn sàng kiểm tra khi gửi**. This confirms the scanner connection on a recognized form. The synthetic checks below verify the Send controls. The React desktop app can stay closed.

Upgrade an existing pilot by running step 1, reloading the extension in step 2 and refreshing ChatGPT in step 3. Current builds use Native Messaging protocol 3. A mismatched host and extension hold the draft.

### Test Send and Enter

Paste this synthetic prompt into a new chat.

```text
Review the sample staging log, then reply OK.
level=warn event=upstream_timeout retry=1
APP_ENV=staging
API_KEY=fixture-key-stage2-123
```

| Test | Click Send | Press Enter |
| --- | --- | --- |
| Keep the synthetic key | The draft stays in the composer and VEILOX reports **Đã giữ bản nháp** with a sensitive-data warning. | Try again with the same draft. Expect the same warning and no chat message. |
| Replace the key line with `API_KEY=YOUR_API_KEY` | One message appears in the chat. | Paste a fresh copy with the placeholder and press Enter. One additional message appears. |

If VEILOX says **Bộ quét cục bộ chưa kết nối**, run `pnpm chatgpt:setup` again, reload the extension, then refresh ChatGPT. Wait for the ready message before checking the credential rule.

The pilot covers the recognized main text composer, the Send button and unmodified Enter. File attachments, voice and other ChatGPT surfaces are outside pilot coverage. A Redact decision keeps the draft in place for manual editing. The live smoke test used a guest session. Use synthetic text to verify a signed-in layout.

To uninstall, remove **VEILOX for ChatGPT** from Chrome extensions, then run `pnpm chatgpt:remove` from the repo root.

Run the isolated fixture with `pnpm exec playwright install chromium`, `cargo build --locked -p veilox-native-host`, and `pnpm run test:stage-2` after installing repo dependencies. See the [Chrome test results](docs/browser-compatibility.md#stage-2-chatgpt-adapter) and [native protocol](protocol/native-messaging.md#stage-2-chatgpt-pilot).

For Stage 3 integration on Windows, also build the debug desktop with `pnpm build --debug --no-bundle -- --locked` and run `pnpm run test:stage-3`. The runner uses temporary Chrome and WebView2 profiles and a temporary database.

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
│   │   ├── veilox-cli/
│   │   │   ├── Cargo.toml
│   │   │   └── src/main.rs             # Local inspection tool for developers
│   │   └── veilox-store/               # Transactional local policy and history
│   ├── native-host/                # Rust host and protocol tests
│   ├── extension/
│   │   ├── stage-1b/              # Loopback-only Chrome fixture extension
│   │   └── stage-2/               # ChatGPT text composer extension
│   └── desktop/
│       ├── frontend/               # React, Tailwind CSS, Vite and pnpm
│       │   ├── src/                # Overview, Playground and typed Tauri calls
│       │   └── package.json
│       ├── tauri.mjs               # Connects the two build directories
│       └── src-tauri/              # Tauri config and Rust commands
├── protocol/                       # Native Messaging and Send contracts
├── policies/                       # Example versioned policy
├── fixtures/                       # Synthetic inputs for repeatable tests
│   ├── logs/
│   ├── dotenv/
│   └── browser/                    # Controlled composer and receiver
├── tests/                          # Cross-component tests
│   └── e2e/                        # Verify what actually reaches the receiver
├── benchmarks/                     # Synthetic detection and latency measurements
├── tools/
│   └── chatgpt/                    # Install and remove the Chrome pilot host
├── docs/                           # Browser compatibility evidence and planned design notes
└── .github/workflows/              # Automated GitHub build and test
```

The CLI is a Rust workspace executable that developers can run to inspect text. Component tests live with their crate or app. Cross-component Chrome tests live in `tests/e2e/`, and reusable synthetic inputs live in `fixtures/`.

For the current inspection path, read [CLI main](apps/crates/veilox-cli/src/main.rs), [Core harness](apps/crates/veilox-core/src/harness.rs), then [inspection tests](apps/crates/veilox-core/tests/inspection.rs). In the browser pilot, the Chrome adapter holds Send, the native host calls the same Core harness, and the adapter applies the decision to that Send attempt. See [the concept brief](concepts_brief.md) for milestones.

## Verify changes

The [VEILOX stage delivery skill](.agent/skills/veilox-stages/SKILL.md) is the maintainer workflow for stage implementation, EGM Goldfish review and publication. Invoke it by its repository path. See the [Stage 3 record](docs/stage-3.md) for current progress.

See the [installation and rollback guide](docs/installation.md) and [release candidate results](docs/stage-4.md) for packaging and platform evidence. [Benchmark commands](benchmarks/README.md)

```text
cargo fmt --all --check
cargo clippy --locked --workspace --all-targets -- -D warnings
cargo test --locked --workspace
```
