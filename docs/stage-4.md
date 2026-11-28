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
| Windows guest ChatGPT Web | Send and Enter passed the protocol 3 UI smoke test. Signed-in layouts are unverified. |
| Windows Chrome and desktop | Native Messaging setup and the WebView2 integration passed using synthetic data. |
| Windows installer | The x64 MSI built locally and its product name, version, per-machine scope and executable payload were checked through Windows Installer. Installed-package launch and removal remain unverified. |
| macOS Chrome and desktop | Native host registration targets the user Library. The CI workflow is configured to exercise a separate loopback Chrome profile and build the application archive. Stock Chrome, live ChatGPT, WKWebView runtime, and installed-package launch and removal are unverified. |
| Signed distribution | Windows signing and macOS notarization remain outside the source-check artifacts. |

Follow the [installation, rollback and removal guide](installation.md). Repeat the synthetic Send checks after changing the browser, extension or host version.

Goldfish review corrected latency endpoints and failure reporting, moved fixture manifests into the active macOS profile, and led to permission-preserving archive and rollback checks.
