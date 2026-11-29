import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { startDesktop } from './desktop-runtime.mjs';

if (process.platform !== 'win32') throw new Error('The desktop fixture requires Windows WebView2.');

const temp = await realpath(tmpdir());
const runDir = await mkdtemp(join(temp, 'veilox-rewrite-'));
const rewritten = 'Explain how to diagnose a database timeout and propose three checks.';
const exampleRewrite = 'Explain why the checkout API returns HTTP 504 only under high load. Give a three-step checklist. Read logs only and leave production settings unchanged.';
const constrainedDraft = 'Checkout chỉ lỗi lúc tải cao. Không đổi cấu hình production.';
const constraintReplies = new Map([
  [constrainedDraft, 'Checkout lỗi lúc tải cao. Không đổi cấu hình production.'],
  [`${constrainedDraft} Nêu log cần xem.`, 'Checkout chỉ lỗi lúc tải cao. Đổi cấu hình production. Nêu log cần xem.'],
  [`${constrainedDraft} Nêu ba bước kiểm tra.`, `${constrainedDraft} Hãy nêu ba bước kiểm tra.`],
]);
const drafts = [];
let releaseReply;
const delayedReply = new Promise((resolve) => { releaseReply = resolve; });
const model = createServer(async (request, response) => {
  if (request.method !== 'POST' || request.url !== '/api/chat') {
    response.writeHead(404).end();
    return;
  }
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const payload = JSON.parse(Buffer.concat(chunks).toString());
  drafts.push(payload.messages[1].content);
  assert.equal(payload.model, 'qwen2.5:3b-instruct-q4_K_M');
  const input = payload.messages[1].content;
  if (input === 'Hold this update') await delayedReply;
  const content = input === 'Check the model output' ? 'API_KEY=fixture-generated-key'
    : input.startsWith('The checkout API') ? exampleRewrite : constraintReplies.get(input) ?? rewritten;
  response.writeHead(200, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ done: true, done_reason: 'stop', message: { content } }));
});

let desktop;
try {
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');
  desktop = await startDesktop(runDir, join(runDir, 'test.sqlite3'), { ollamaPort: model.address().port });
  const { page } = desktop;
  const button = (name) => page.getByRole('button', { name, exact: true });
  const draft = page.getByLabel('Draft text');
  await page.getByText('Core connected', { exact: true }).waitFor();
  await button('Open playground').click();
  const comparison = page.getByRole('region', { name: 'Compare prompts' });

  const blocked = 'Debug this output\nAPI_KEY=fixture-input-key';
  await draft.fill(blocked);
  await button('Rewrite prompt').click();
  await page.getByText(/VEILOX blocked the draft before sending it to Qwen/).waitFor();
  assert.deepEqual(drafts, []);
  assert.equal(await draft.inputValue(), blocked);
  assert.equal(await comparison.count(), 0);

  const original = 'Please debug a timeout for qa-rewrite@example.com.';
  await draft.fill(original);
  await button('Rewrite prompt').click();
  await comparison.getByText(rewritten, { exact: true }).waitFor();
  await comparison.getByText(original, { exact: true }).waitFor();
  await comparison.getByText(/VEILOX masked the detected information/).waitFor();
  assert.deepEqual(drafts, ['Please debug a timeout for [REDACTED_EMAIL].']);
  await button('Keep original').click();
  assert.equal(await draft.inputValue(), original);
  await button('Rewrite prompt').click();
  await button('Use rewrite').click();
  assert.equal(await draft.inputValue(), rewritten);

  await draft.fill('Check the model output');
  await button('Rewrite prompt').click();
  await page.getByText(/VEILOX held the rewrite because it failed the final check/).waitFor();
  assert.equal(await comparison.count(), 0);
  assert.equal(await draft.inputValue(), 'Check the model output');
  assert.equal(await page.getByText('API_KEY=fixture-generated-key', { exact: true }).count(), 0);

  await draft.fill('Hold this update');
  const started = once(model, 'request');
  await button('Rewrite prompt').click();
  await started;
  const waiting = page.getByText(/Waiting for local Qwen/);
  await waiting.waitFor();
  await draft.fill('A newer draft');
  releaseReply();
  await waiting.waitFor({ state: 'hidden' });
  assert.equal(await comparison.count(), 0);
  assert.equal(await draft.inputValue(), 'A newer draft');

  for (const original of [constrainedDraft, `${constrainedDraft} Nêu log cần xem.`]) {
    await draft.fill(original);
    await button('Rewrite prompt').click();
    await page.getByRole('alert').filter({ hasText: 'changed or omitted a restriction' }).waitFor();
    assert.equal(await comparison.count(), 0);
    assert.equal(await draft.inputValue(), original);
  }

  const validDraft = `${constrainedDraft} Nêu ba bước kiểm tra.`;
  await draft.fill(validDraft);
  await button('Rewrite prompt').click();
  await comparison.getByText(constraintReplies.get(validDraft), { exact: true }).waitFor();

  await draft.fill('');
  await button('Try a rewrite example').click();
  const heading = comparison.getByRole('heading', { name: 'Compare prompts' });
  await heading.waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'rewrite-title');
  assert.equal(drafts.at(-1), await draft.inputValue());
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async (text) => { document.body.dataset.copiedRewrite = text; },
    });
  });
  await button('Copy rewrite').click();
  await page.getByText('Rewrite copied.', { exact: true }).waitFor();
  assert.equal(await page.locator('body').getAttribute('data-copied-rewrite'), exampleRewrite);

  console.log('Rewrite IPC / blocked input made no request, redaction and draft choices work, unsafe or stale output was held, and changed restrictions could not be copied. The example opens a copyable result.');
} finally {
  releaseReply();
  await desktop?.close();
  if (model.listening) {
    model.closeAllConnections();
    await new Promise((resolve, reject) => model.close((error) => error ? reject(error) : resolve()));
  }
  const target = await realpath(runDir);
  if (dirname(target).toLowerCase() === temp.toLowerCase() && basename(target).startsWith('veilox-rewrite-')) {
    await rm(target, { recursive: true, force: true, maxRetries: 6, retryDelay: 350 });
  }
}
