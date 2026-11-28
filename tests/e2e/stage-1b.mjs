import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import '../../apps/extension/stage-1b/config.js';
import { startReceiver } from '../../fixtures/browser/receiver.mjs';

if (process.platform !== 'win32') {
  throw new Error('The Stage 1B fixture runner currently registers the native host on Windows.');
}

const fixture = globalThis.VEILOX_STAGE1B;
const extensionDir = fileURLToPath(new URL('../../apps/extension/stage-1b/', import.meta.url));
const executable = fileURLToPath(new URL('../../target/debug/veilox-native-host.exe', import.meta.url));
const testDelayMs = 500;
const registryKeys = ['ChromeForTesting', 'Chrome'].map(
  (browser) => 'HKCU\\Software\\Google\\' + browser + '\\NativeMessagingHosts\\' + fixture.host,
);
const plainText = 'Résumé de build: Vietnamese text Viết bản tóm tắt.';
const registered = [];

await access(executable).catch(() => {
  throw new Error('Build the fixture host first: cargo build --locked -p veilox-native-host');
});
const manifest = JSON.parse(await readFile(join(extensionDir, 'manifest.json'), 'utf8'));
const digest = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex');
const extensionId = [...digest.slice(0, 32)].map((digit) => 'abcdefghijklmnop'[parseInt(digit, 16)]).join('');

const temporaryRoot = await realpath(tmpdir());
const directory = await mkdtemp(join(temporaryRoot, 'veilox-stage1b-'));
const manifestPath = join(directory, 'host.json');
let receiver;
let control;
let protectedBrowser;

function registerHost() {
  for (const key of registryKeys) {
    const query = spawnSync('reg.exe', ['query', key], { windowsHide: true });
    if (query.error) throw query.error;
    if (query.status !== 1) throw new Error('Fixture registry key already exists or is unavailable: ' + key);
    execFileSync('reg.exe', ['add', key, '/ve', '/t', 'REG_SZ', '/d', manifestPath], { windowsHide: true });
    registered.push(key);
  }
}

function removeHost() {
  for (const key of registered.slice().reverse()) {
    const output = execFileSync('reg.exe', ['query', key, '/ve'], { windowsHide: true, encoding: 'utf8' });
    const value = output.match(/^\s+.+?\s+REG_SZ\s+([^\r\n]+)$/m)?.[1].trim();
    if (value !== manifestPath) {
      throw new Error('Fixture registry entry was changed during the run: ' + key);
    }
    execFileSync('reg.exe', ['delete', key, '/f'], { windowsHide: true });
    registered.pop();
  }
}

async function awaitCount(expected, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (receiver.received.length < expected && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(receiver.received.length, expected, 'receiver request count');
}

const methods = [
  ['Button', (page) => page.getByRole('button', { name: 'Send' }).click()],
  ['Enter', (page) => page.locator('#draft').press('Enter')],
];

async function check(page, method, submit, { label, text, state, edit, repeat, expected }) {
  receiver.received.length = 0;
  await page.goto(fixture.url);
  const status = page.locator('#status');
  const draft = page.getByRole('textbox', { name: 'Draft' });
  await page.waitForFunction(() => document.querySelector('#status')?.dataset.veiloxState === 'armed');
  await draft.fill(text);
  await submit(page);
  if (edit || repeat) {
    assert.equal(await status.getAttribute('data-veilox-state'), 'checking', label + ' mutation must precede reply');
  }
  if (edit) await edit(draft);
  if (repeat) await submit(page);
  await page.waitForFunction(
    (state) => document.querySelector('#status')?.dataset.veiloxState === state,
    state,
    { timeout: 5000 },
  );
  // Wait past the artificial host pause so a duplicate dispatch would be observable.
  if (repeat) await new Promise((resolve) => setTimeout(resolve, testDelayMs + 100));
  const actual = receiver.received.map(({ text }) => text);
  assert.deepEqual(actual, expected, method + ' / ' + label);
  console.log(method + ' / ' + label + ' — ' + actual.length + ' receiver request(s)');
}

try {
  receiver = await startReceiver(fixture.url);
  control = await chromium.launch({ channel: 'chromium' });
  const baseline = await control.newPage();
  for (const [method, submit] of methods) {
    receiver.received.length = 0;
    await baseline.goto(fixture.url);
    await baseline.getByRole('textbox', { name: 'Draft' }).fill('Control fixture message');
    await submit(baseline);
    await awaitCount(1);
    assert.equal(receiver.received[0].text, 'Control fixture message');
    console.log(method + ' / unprotected form control — 1 receiver request');
  }
  await control.close();
  control = null;

  await writeFile(manifestPath, JSON.stringify({
    name: fixture.host,
    description: 'VEILOX local Stage 1B fixture host',
    path: executable,
    type: 'stdio',
    allowed_origins: ['chrome-extension://' + extensionId + '/'],
  }));
  registerHost();
  protectedBrowser = await chromium.launchPersistentContext(join(directory, 'profile'), {
    channel: 'chromium',
    args: ['--disable-extensions-except=' + extensionDir, '--load-extension=' + extensionDir],
    env: { ...process.env, VEILOX_STAGE1B_DELAY_MS: String(testDelayMs) },
  });
  const worker = protectedBrowser.serviceWorkers()[0] ?? await protectedBrowser.waitForEvent('serviceworker');
  assert.equal(new URL(worker.url()).hostname, extensionId);
  const page = await protectedBrowser.newPage();

  const cases = [
    { label: 'Allow', text: plainText, state: 'sent', expected: [plainText] },
    { label: 'Block', text: 'API_KEY=stage1b-synthetic-fixture-key', state: 'block', expected: [] },
    {
      label: 'edited draft', text: plainText, state: 'stale', expected: [],
      edit: (draft) => draft.fill('Changed while the host was checking'),
    },
    {
      label: 'edit and restore', text: plainText, state: 'stale', expected: [],
      edit: async (draft) => { await draft.fill('A later edit'); await draft.fill(plainText); },
    },
    { label: 'duplicate Send', text: plainText, state: 'sent', expected: [plainText], repeat: true },
    { label: 'Redact held', text: 'Contact demo@example.com', state: 'redact', expected: [] },
  ];
  for (const [method, submit] of methods) {
    for (const test of cases) await check(page, method, submit, test);
  }
  removeHost();
  await check(page, 'Button', methods[0][1], {
    label: 'missing native host', text: plainText, state: 'unavailable', expected: [],
  });
  const cdp = await protectedBrowser.newCDPSession(page);
  const { product } = await cdp.send('Browser.getVersion');
  await cdp.detach();
  console.log('Chrome for Testing (' + product + ') — 15 receiver checks passed.');
} finally {
  try {
    await Promise.all([control?.close(), protectedBrowser?.close()]);
  } finally {
    try {
      removeHost();
    } finally {
      if (receiver) await new Promise((resolve, reject) => receiver.server.close((error) => error ? reject(error) : resolve()));
      const actual = await realpath(directory);
      if (dirname(actual) !== temporaryRoot || !basename(actual).startsWith('veilox-stage1b-')) {
        throw new Error('Refusing to clean an unexpected fixture directory.');
      }
      await rm(actual, { recursive: true, force: true, maxRetries: 4 });
    }
  }
}
