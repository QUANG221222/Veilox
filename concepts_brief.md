# VEILOX local protection for ChatGPT prompts

- **Author** — QUANG221222
- **Date** — 2026-11-27
- **Status** — MVP audience confirmed. Six Goldfish reviews completed. Proposed implementation changes await sign-off.
- **Source** — VEILOX Specification 1.0 and the project owner's scope decision on 2026-11-27.

## Overview

VEILOX is for developers who use ChatGPT Web daily and paste logs or the contents of `.env` files while troubleshooting. It checks the active draft locally when the user tries to send it through a supported path. The first browser pilot aims to stop accidental submission of recognized API keys, tokens, and passwords while keeping ordinary troubleshooting text easy to send.

The current Rust library and CLI recognize common email addresses and private key headers. The three credential categories that motivated the MVP still need detectors and tests. The browser integration also needs to be built and verified.

## Goldfish analysis

### Blockers for browser enforcement

1. **Release a checked submission at most once.** Tie each held attempt to its composer, exact draft and active policy revision. Edits, navigation, expired replies and disconnection invalidate that attempt. Preserve the draft and show a way to retry when the check fails. In a controlled browser fixture, require zero receiver calls for Block, timeout and invalidated attempts. Require exactly one request with the expected body for successful Allow and, when enabled, Redact, including when Send is pressed repeatedly. Verify button and Enter separately and include IME composition in the fixture. A Send check cannot establish whether the page transmitted draft content earlier. Publish the specific paths verified on the live site. *(Design, Structural, Comprehension, Zoom-Out)*
2. **Check extension and host compatibility before showing protection as ready.** Define a Native Messaging handshake and the supported version pairs. Track protocol versions independently of policy revisions. Document the message schema, including the current discrepancy where the specification lists a `source` field and omits it from the example. Use extension-owned attempt IDs for correlation. Treat unsupported pairs as unavailable and keep any intercepted attempt held. Test older-extension/newer-host and newer-extension/older-host pairs and an update during a pending check. Start live enforcement with an opt-in pilot and recheck the current page before restoring or rolling back support. See [Chrome Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging). *(Implementation Readiness, Structural, Codebase Details)*

### Major findings

- **Measure coverage and false blocks on developer inputs.** Choose a named first set of API key, token and password formats. Pair synthetic secret-bearing cases with realistic clean logs, `.env.example` placeholders, empty values and already scrubbed values. Record misses per rule and false blocks per clean draft. Use a representative troubleshooting task to compare manual redaction with the VEILOX workflow before setting the release threshold. A private key marker can appear in harmless documentation. An Allow decision means no active rule matched. *(Zoom-Out, Comprehension)*
- **Show what happened to the attempt.** Display ready, checking and unavailable states where the user sends the message. If VEILOX held the message, say it stayed unsent and explain what the user can do. On Block, show the credential type and its location, preserve the draft, return focus to editing and check again on the next Send. Keep credential values out of messages. If browser Redact ships, require confirmation of the edited draft before sending. Give oversized drafts and an overloaded host distinct recovery instructions. *(Comprehension, Design, Codebase Details)*
- **Keep detectors, policy and browser logic independently testable.** Reuse the current Rust core and CLI for synthetic tests. Use a small rule catalog in code and a fixed default policy for the pilot. As rules grow, have detectors return rule IDs and UTF-8 byte ranges, and let the policy layer rank actions and resolve overlapping redactions. Keep the decision interface independent of Native Messaging and the ChatGPT adapter. Specify the Approval flow before enabling it. *(Structural, Design, Zoom-Out)*
- **Bound work and measure failures alongside latency.** Keep the 64 KiB text limit for the first pilot, define a separate encoded message limit and bound pending work across tabs before enabling live enforcement. Measure warm and cold paths, maximum-size inputs and concurrent tabs. Break out adapter, transport, host startup and inspection time, and count timeouts and failures. Apply the metadata-only rule to browser and host diagnostics from the first integration test. Verify with synthetic markers that original text, redacted text, credential values and raw frames stay out of diagnostics. *(Design, Codebase Details)*
- **Preserve local policy and purge behavior across updates.** When settings and SQLite history are introduced, version the two formats independently. Migrate atomically, keep the last valid policy, preserve newer data an older build cannot read, and verify that rollback cannot restore purged events. *(Implementation Readiness)*

## Goals and boundaries

- Prioritize API keys, tokens and passwords in pasted logs and pasted `.env` text. Keep inspection local and retain the existing email and private key header tests.
- Verify the Chrome Send path early with the existing clean Allow and private key Block fixtures. Keep file uploads, voice, mobile, additional providers and tool calls outside this pilot.
- A fixed policy is proposed for the first pilot. Configurable rules, Approval, the desktop policy editor and persistent history remain in the full MVP roadmap from the specification.

## Alternatives weighed

- **Manual local scrubber.** Useful for testing the rules and as a comparison in user sessions. It requires developers to remember to use it on each paste.
- **Rust in the extension through WebAssembly.** Could remove native-host installation and version coordination. Compare it with Native Messaging on installation, updates, cold starts and future policy or audit requirements. Native Messaging remains the baseline from the specification pending the integration spike.
- **Dashboard first.** Gives users an early view of status and policies. The credential tests and browser spike answer the most urgent questions before dashboard work.
- **API proxy.** Can enforce policy on clients configured to use it. It changes the workflow for developers who use ChatGPT Web and remains a later option.

## Implementation plan

| Stage | Deliverable | Acceptance |
| --- | --- | --- |
| 0. Local proof | Rust workspace, core and CLI | Done on Windows with Rust 1.100.0. Five core tests and five CLI smoke checks passed. Formatting and Clippy passed. |
| 1A. Credential rules | Fixed first set of API key, token and password rules using the existing Rust inspection path | Name the supported formats and publish synthetic per-rule misses and clean-draft false blocks. Verify existing Allow, Redact and private key Block behavior. |
| 1B. Chrome feasibility spike | Run alongside 1A using a controlled test page, existing Allow and Block cases, and a manual compatibility check on ChatGPT Web | Fixture sends exactly once on Allow and never on Block. Document verified button and Enter paths and adapter limits. Use the result to decide whether to proceed with browser enforcement. |
| 2. Browser pilot | Chrome adapter, compatible local host and one held-attempt lifecycle | Verify the handshake, mixed versions, duplicate Send, edits, IME, disconnect, invalid and stale replies, size limits and recovery without leaking text into diagnostics. Report what the receiver got and what the user saw. |
| 3. Full MVP management | Configurable versioned policy, desktop onboarding and playground, local audit history | Validate the policy and retain the last valid version. If Approval is included, preserve required redactions and specify who can approve. Verify SQLite purge and migration behavior. |
| 4. Release candidate | Benchmark, compatibility checks and packaging | Publish measured warm and cold results, failure rates and the live compatibility matrix. Verify installation on Windows and macOS. |

## Open decisions

- Choose initial credential formats and release thresholds for per-rule misses and false blocks.
- Approve the proposed parallel pilot and the placement of configurable policies, Approval and desktop history in the full MVP milestone.
- Define who grants Approval and how long it is valid before exposing that action.

## Goldfish reviewers

Completed by Design, Codebase Details, Zoom-Out, Comprehension, Implementation Readiness and Structural. Reviewers read the scoped brief and their assigned standards. Review results concern the design. Browser and credential acceptance measurements are still pending.
