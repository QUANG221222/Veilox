# Stage 4 release candidate

Stage 4 records synthetic coverage, browser measurements and packaging verification. Stage 3 established the Windows browser and desktop paths in commit `165e74c`. [Stage 3 evidence](stage-3.md)

## Synthetic corpus

On Windows, the 38 labeled drafts produced zero unexpected decisions and zero unexpected replacement texts. Zero of 15 Allow-labeled drafts were blocked.

| Rule | Labeled matches | Misses |
| --- | ---: | ---: |
| API key assignment | 5 | 0 |
| Bearer authorization | 2 | 0 |
| Password assignment | 12 | 0 |
| Token assignment | 6 | 0 |
| Email | 2 | 0 |

The corpus is synthetic and case-labeled. The results measure those fixtures. Other detectors and real developer prompts require separate coverage evidence.

## Browser measurements

Windows, Chrome for Testing 159.0.8154.6, Node.js 22.12.0 and a debug Rust host. This is one observed run with no injected inspection delay. End-to-end timings include Playwright and loopback HTTP.

| Test | Received / attempts | p50 | p95 |
| --- | ---: | ---: | ---: |
| First send in a fresh profile | 1 / 1 | 340.9 ms | 340.9 ms |
| Warm sequential | 20 / 20 | 177.7 ms | 200.1 ms |
| 64 KiB, one tab | 3 / 3 | 204.4 ms | 213.8 ms |
| 64 KiB, four tabs | 12 / 12 | 247.2 ms | 1261.8 ms |
| 64 KiB, eight tabs | 24 / 24 | 283.8 ms | 2081.2 ms |

There were zero held or failed attempts in this run. End-to-end timing includes scheduling, dispatch and local HTTP. It cannot establish time remaining inside the pilot deadline or isolate latency within the browser and host. [Benchmark procedure](../benchmarks/README.md) · [Aggregate JSON](../benchmarks/results/windows-chrome-159.json)

## Platform verification

| Platform or surface | Current evidence |
| --- | --- |
| Windows ChatGPT Web | Send and Enter passed the protocol 3 guest UI smoke test. The [signed-in smoke test](browser-compatibility.md#signed-in-chatgpt-web-smoke-test) is pending in a browser session with both sign-in and VEILOX. |
| Windows Chrome and desktop | Native Messaging setup and the WebView2 integration passed using synthetic data. |
| Windows installer | The x64 MSI built locally and its product name, version, per-machine scope and executable payload were checked through Windows Installer. The hosted job installed the same source candidate, observed its desktop window, and removed the installation. |
| macOS Chrome and desktop | The hosted job verified registration and removal, the isolated Chrome fixture, the arm64 application archive, executable permissions after extraction, process startup, and removal of the extracted bundle. Stock Chrome, live ChatGPT and full desktop IPC on macOS remain unverified. |
| Signed distribution | Windows signing and macOS notarization remain outside the source-check artifacts. |

Follow the [installation, rollback and removal guide](installation.md). Repeat the synthetic Send checks after changing the browser, extension or host version.

Goldfish review corrected latency endpoints and failure reporting, moved fixture manifests into the active macOS profile, and led to permission-preserving archive and rollback checks.

The first hosted run at `7c897e4` passed on macOS. Its Windows job passed the Rust, desktop unit, setup and Stage 1B checks, then timed out waiting for the WebView2 test endpoint. Chromium WebView2 ignores browser-argument environment overrides for elevated processes. The debug Windows fixture now passes its loopback port and isolated profile through Tauri's window configuration. The workflow also checks the runtime prerequisite and adds process startup and removal smoke checks for the bundles. These smoke checks do not assert rendering of individual views. [First GitHub Actions run](https://github.com/QUANG221222/Veilox/actions/runs/46102723605) · [WebView2 behavior](https://github.com/MicrosoftEdge/WebView2Feedback/issues/5645)

The hosted run at `153c89a` passed on both platforms. Windows passed the full 41-check browser and desktop integration plus the MSI install, window and uninstall smoke. macOS passed the 29-check Chrome fixture and the application archive smoke. The run published `veilox-windows-x64` and `veilox-macos-arm64`. [Successful GitHub Actions run and artifacts](https://github.com/QUANG221222/Veilox/actions/runs/46103618618)
