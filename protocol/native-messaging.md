# Stage 1B Native Messaging fixture contract

The Stage 1B spike covers the controlled composer at `http://127.0.0.1:4178/veilox-fixture/` in a dedicated browser profile. Its receiver is the fixture's local POST endpoint. Its extension has no ChatGPT Web match pattern.

| Item | Contract |
| --- | --- |
| Host | `com.veilox.stage1b`. Allowed extension ID `dochdflcpoelhaafcnjankebgkhgichb`. The native manifest and host both check the Chrome extension origin. |
| Exchange | One `chrome.runtime.sendNativeMessage` call and one reply per inspection. Each message carries protocol major `1`. An unsupported version cannot release a Send. |
| Frame | Four-byte unsigned payload length in platform-native byte order, then UTF-8 JSON. Requests accept up to 400 KiB encoded and 64 KiB for the draft text. The host stops on a truncated or out-of-range frame and checks length before allocation. |
| Request | `version`, `kind` set to `inspect`, `id` and `text`. An ID is 1–64 ASCII letters, digits, underscores or hyphens. The extension generates a UUID per attempt. |
| Reply | `version`, `id` and `status`. Status `ok` includes `action` of `allow`, `block` or `redact`. Status `error` includes a fixed `code`. The host includes no prompt, replacement or finding values in replies or diagnostics. |
| Deadline | 2.5 seconds per native request. Transport failure, a late reply, unknown fields or values, version mismatch, oversize text or wrong ID leaves the attempt unsent. |
| Fixture Redact | Hold the draft and show that the rule requires editing. Browser redaction and confirmation remain out of scope. |
| Test timing | The test runner sets a 500 ms fixture-only host reply delay to exercise an edit during inspection. The host accepts a configured delay up to 1 second. The default is zero. |

## Commit point

The fixture has a real HTML form. A regular button click and Enter in the single-line text field both submit it. The adapter prevents the default action synchronously, captures the exact draft, and records its edit revision before inspection. A repeated submission during a pending attempt stays held. An input edit invalidates that attempt even when the user restores identical text.

The adapter compares the reply's version and ID, the revision and the current input immediately before dispatch. Allow serializes the captured draft into the local POST without yielding between validation and dispatch. The attempt stays pending until that request completes. Block, Redact, invalidation and inspection errors issue no POST. The adapter never automatically retries. A new Send is required after editing.

The receiver tests count actual HTTP POST requests and check the submitted body. A plain browser control run verifies that the fixture form itself can submit without the extension. Windows automation registers the fixture host only for the current user, checks that it owns each entry it removes, and uses an isolated Chrome for Testing browser profile managed by Playwright.

## Stage 2 ChatGPT pilot

The Stage 2 extension runs at document start in the top-level frame on `https://chatgpt.com/*`. Its per-user Windows host is `com.veilox.stage2`. The Chrome native manifest and the Rust host accept the extension origin `chrome-extension://gkebfjjehoicppgdbodbocmpedallfim/`. Stage 2 keeps the one-request, one-reply exchange and the Stage 1B frame and input limits.

| Item | Contract |
| --- | --- |
| Hello | `{version:2, kind:"hello", id}` expects `status:"ready"`, protocol version, the same ID, and `policyRevision:"stage1a-v1"`. This drives the initial readiness indicator. |
| Inspect | `{version:2, kind:"inspect", id, policyRevision:"stage1a-v1", text}` returns `status:"ok"` and an action, or `status:"error"` and a fixed code. Replies contain the protocol version, correlated ID when valid, and policy revision. |
| Send | The adapter captures the supported button click, unmodified Enter outside IME composition, and submits from the recognized form. A correlated Allow clicks the composer button once, provided the composer, route, edit revision and current text still agree. The website owns the actual submission. |
| Hold | Block, Redact, oversized or edited drafts, disconnect, timeout and mismatched replies keep the intercepted attempt unsent. The user edits and tries again. No prompt or replacement text is emitted by the native host. |

The one-shot host opens a new connection per request, so a later Send can recover from a previous host failure when Chrome can launch the host again. The service worker times each request out after 2.5 seconds. The Stage 2 fixture changes the match pattern to loopback and uses a separate host alias to avoid modifying a developer's installed pilot.

## Stage 3 shared policy

The current ChatGPT extension and host use protocol `3` on the same host name and extension origin. The version 2 description above records the original pilot. Upgrade both components together. Version mismatches keep an intercepted draft held.

- A `hello` reply carries an opaque `policyRevision` token derived from the active database identity and policy revision. The extension keeps it in memory for the request. The token is neither a draft value nor a protocol version.
- Each intercepted attempt performs a fresh `hello` and sends the token with the version 3 `inspect` request. The host checks the token before inspection and verifies the snapshot when it records decision metadata. If the active policy changed, the host returns `policy_changed` and the extension keeps the draft for a new Send.
- Before releasing Allow, the extension confirms the active revision once more and the content script rechecks the draft on the same Send attempt. The content script limits the intercepted attempt to 2.5 seconds and checks the deadline again immediately before release. Updates that commit after the final revision check apply on the next attempt.
- The original frame and input limits still apply. Successful decisions include the correlated ID, version, token and action. Errors include the correlated ID when available, version and a fixed code. The SQLite record describes a local decision. A browser edit or deadline can still stop submission after that decision.

[Chrome Native Messaging documentation](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) · [Playwright extension testing](https://playwright.dev/docs/chrome-extensions)
