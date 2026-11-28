# VEILOX synthetic benchmarks

Run the Core report and the Chrome benchmark separately from the repository root.

```bash
pnpm install --frozen-lockfile
cargo run --locked -q -p veilox-core --example evaluate
pnpm exec playwright install chromium
cargo build --locked -p veilox-native-host
pnpm run bench:browser
```

The Core command uses the versioned log and dotenv fixtures. A labeled match counts only when its rule and UTF-8 byte range both match. False blocks count Allow-labeled drafts that actually Block. The report contains aggregate counts and rule IDs.

The browser command runs the Chrome adapter with no artificial scanner delay in a temporary profile. It measures the first send in that profile after readiness, 20 subsequent sequential sends in fresh tabs in the same profile, and three batches each at one, four and eight tabs with 64 KiB drafts. Timing starts at the automation's Send or Enter call and ends at the receiver's timestamp for the parsed matching draft. It includes Playwright and local HTTP overhead. The script reports received counts, outcomes and nearest-rank p50 and p95 for received drafts. The first sample is a single observation.

Each successful receiver body must match the corresponding synthetic draft. The output includes observed hold states, a status deadline, missing receipts and automation failures during submission. A fixture setup or receiver integrity failure aborts the run. Neither benchmark establishes real-world detector coverage, live ChatGPT latency or a release performance guarantee. [Recorded results](../docs/stage-4.md)
