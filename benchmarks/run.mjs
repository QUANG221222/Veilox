import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';

const MAX_BYTES = 64 * 1024;
const terminal = new Set(['released', 'unavailable', 'form-changed', 'stale', 'policy-changed', 'block', 'redact']);

function percentile(values, fraction) {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return Math.round(sorted[Math.ceil(sorted.length * fraction) - 1] * 10) / 10;
}

export async function measureBrowser(context, receiver, openDraft, methods, badge) {
  let attempt = 0;
  const report = [];

  async function batch(tabCount, maxSize) {
    receiver.received.length = 0;
    const group = await Promise.all(Array.from({ length: tabCount }, async () => {
      const page = await context.newPage();
      const sequence = attempt++;
      const marker = 'Synthetic benchmark draft ' + sequence + '\n';
      const text = maxSize ? marker + 'x'.repeat(MAX_BYTES - marker.length) : marker + 'Review this staging log.';
      await openDraft(page, text, 'ready');
      return { page, text, submit: methods[sequence % methods.length][1] };
    }));

    try {
      const results = await Promise.all(group.map(async ({ page, text, submit }) => {
        const start = performance.now();
        let state = 'status-deadline';
        let receipt;
        try {
          await submit(page);
          while (performance.now() - start < 4000) {
            const badgeState = await page.locator(badge).getAttribute('data-state', { timeout: 1000 });
            if (terminal.has(badgeState)) {
              state = badgeState;
              break;
            }
            await pause(10);
          }
          if (state === 'released') {
            do {
              receipt = receiver.received.find((entry) => entry.text === text);
              if (receipt) break;
              await pause(10);
            } while (performance.now() - start < 4000);
            if (!receipt) state = 'no-receiver-request';
          }
        } catch {
          state = 'automation-failed';
        }
        return { state, milliseconds: receipt ? receipt.parsedAt - start : null, released: state === 'released' };
      }));
      const expected = group.filter((_, index) => results[index].released).map(({ text }) => text).sort();
      const actual = receiver.received.map(({ text }) => text).sort();
      assert.equal(actual.length, expected.length, 'receiver count must match released attempts');
      assert.ok(actual.every((text, index) => text === expected[index]), 'receiver bodies must equal inspected drafts');
      return results;
    } finally {
      await Promise.all(group.map(({ page }) => page.close()));
    }
  }

  async function scenario(name, iterations, tabs, maxSize = false) {
    const results = [];
    for (let index = 0; index < iterations; index++) results.push(...await batch(tabs, maxSize));
    const received = results.filter((sample) => sample.released);
    const outcomes = {};
    for (const { state } of results) outcomes[state] = (outcomes[state] ?? 0) + 1;
    report.push({
      name, tabs, attempts: results.length, received: received.length, outcomes,
      p50_ms: percentile(received.map((sample) => sample.milliseconds), 0.5),
      p95_ms: percentile(received.map((sample) => sample.milliseconds), 0.95),
    });
  }

  await scenario('first_send_in_fresh_profile', 1, 1);
  await scenario('warm_sequential', 20, 1);
  for (const tabs of [1, 4, 8]) await scenario('max_size', 3, tabs, true);
  const cdp = await context.newCDPSession(context.pages()[0]);
  const { product } = await cdp.send('Browser.getVersion');
  await cdp.detach();
  console.log(JSON.stringify({
    browser: product,
    node: process.version,
    platform: process.platform,
    architecture: process.arch,
    host_profile: 'debug',
    report,
  }, null, 2));
}
