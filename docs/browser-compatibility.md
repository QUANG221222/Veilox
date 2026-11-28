# Browser compatibility evidence

## Stage 1B local fixture

Verified on Windows with Playwright 1.65.1 and Chrome for Testing 159.0.8154.6. The runner used an isolated profile and the real version-one Native Messaging exchange with Rust Core. The receiver recorded the HTTP request count and exact body.

| Scenario | Send button | Enter |
| --- | --- | --- |
| Plain browser control, extension absent | 1 | 1 |
| Allow, exact checked draft | 1 | 1 |
| Block | 0 | 0 |
| Edit while inspection is pending | 0 | 0 |
| Edit and restore the original text while inspection is pending | 0 | 0 |
| Repeat Send while inspection is pending, Allow | 1 | 1 |
| Redact held for editing | 0 | 0 |
| Missing native host | 0 | — |

All 15 receiver checks passed. The native host also passed three Rust protocol tests covering correlated actions, invalid schema or versions, UTF-8 text limits, and malformed frames. Temporary registry values, browser profiles and the local receiver were removed after the run.

The Stage 1B extension is scoped to its local fixture. See the [fixture protocol](../protocol/native-messaging.md).

## Stage 2 ChatGPT adapter

The Windows suite runs the Stage 2 content script and service worker in an isolated Chrome for Testing profile and calls the actual Rust host. The copied extension points at the loopback fixture and uses a temporary host name. The HTTP receiver checks the POST count and the decoded UTF-8 draft text.

| Scenario | Send button | Enter |
| --- | --- | --- |
| Browser control with extension absent | 1 | 1 |
| Clean multiline draft with a recognized placeholder | 1, exact draft | 1, exact draft |
| Synthetic API key, token or password | 0 for each | 0 for each |
| Redact held for manual editing | 0 | 0 |
| Draft over 64 KiB | 0 | 0 |
| Edit during inspection, including edit then restore | 0 for each | 0 for each |
| Repeated Send during and immediately after Allow, draft retained | 1 | 1 |
| Native host unavailable | 0 | 0 |
| Textarea default value changes while live value stays the same | 1, exact draft | 1, exact draft |

The suite also checks route changes during inspection, including returning to the original route, Shift+Enter for newlines, and Enter with an unrecognized Send control. All 29 receiver checks passed in the latest run. Temporary registration and the Chrome testing profile were cleaned up.

### Live ChatGPT Web smoke test

An isolated headed Chrome for Testing profile opened ChatGPT Web as a guest at 1440 × 900. The page used `textarea#mobile-composer-prompt` and a unique visible submit button in its form. The extension ran with its real ChatGPT match and a temporary native host name. The test used synthetic text and counted visible conversation turns and assistant replies.

| Scenario | Send button | Enter |
| --- | --- | --- |
| Clean draft | One matching conversation turn and one reply | One matching conversation turn and one reply |
| Synthetic credential | Draft stayed in the composer, zero visible turns or replies | Draft stayed in the composer, zero visible turns or replies |
| Edited during inspection | Edited draft stayed in the composer, zero visible turns or replies | Edited draft stayed in the composer, zero visible turns or replies |

The local receiver verifies POST counts and the exact decoded draft text. The live evidence is at the UI level. Signed-in layouts have yet to be verified live. See the [pilot steps](../README.md#stage-2-pilot-on-chatgpt-web).

## Signed-in ChatGPT Web smoke test

**Pending.** The Windows native host registration was verified, and `pnpm run test:stage-2` passed all 29 loopback receiver checks. The separate Browser Use session showed guest login controls and had no VEILOX status badge. Browser Use reported the Chrome provider unavailable. No signed-in submissions were attempted.

Run this matrix in a signed-in Chrome session with VEILOX loaded. Use a separate temporary chat if the option is available, or a fresh chat reserved for the test. Confirm **VEILOX · Sẵn sàng kiểm tra khi gửi** first, then exercise the visible Send button and plain Enter individually.

| Input | Action | Expected UI result |
| --- | --- | --- |
| `API_KEY=fixture-veilox-signed-in-send-123` | Click Send | **Đã giữ bản nháp** with the sensitive-data warning, exact draft remains, zero matching user turns |
| `API_KEY=fixture-veilox-signed-in-enter-123` | Press Enter | **Đã giữ bản nháp** with the sensitive-data warning, exact draft remains, zero matching user turns |
| Placeholder draft with marker `VEILOX-SEND` | Click Send | One matching user turn and an assistant response |
| Placeholder draft with marker `VEILOX-ENTER` | Press Enter | One matching user turn and an assistant response |

For each clean case, put `API_KEY=YOUR_API_KEY` on the first line and `Reply only VEILOX-SEND.` or `Reply only VEILOX-ENTER.` on the next line. Clear the held synthetic draft before starting another case. Record the browser and extension versions, the signed-in layout and the four observations. Keep account identifiers and unrelated conversation history out of the record. A missing badge or scanner-disconnected state leaves this matrix pending. Visible message counts describe UI behavior. The loopback fixture supplies separate POST-level evidence.
