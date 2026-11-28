import assert from 'node:assert/strict';
import { access, cp, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright';
import { startReceiver } from '../../fixtures/browser/receiver.mjs';
import {
  executable, extensionDir, extensionId, setHostRegistration, writeHostManifest,
} from '../../tools/chatgpt/native-host.mjs';

if (process.platform !== 'win32') throw new Error('The Stage 2 fixture runs on Windows.');
await access(executable).catch(() => {
  throw new Error('Build the host first with cargo build --locked -p veilox-native-host.');
});

const url = 'http://127.0.0.1:4179/veilox-chatgpt/';
const clean = 'Tóm tắt log thử nghiệm\nAPI_KEY=YOUR_API_KEY';
const twoSteps = [
  ['Send', (page) => page.getByRole('button', { name: 'Send' }).click()],
  ['Enter', (page) => page.getByRole('textbox', { name: 'Draft' }).press('Enter')],
];
const badge = '#veilox-stage2-status';
const fixtureHost = 'com.veilox.stage2_fixture';
const hostBrowsers = ['Chrome', 'ChromeForTesting'];
const temp = await realpath(tmpdir());
const runDir = await mkdtemp(join(temp, 'veilox-stage2-'));
const hostManifest = join(runDir, 'host.json');
const registered = [];
let receiver;
let control;
let context;
let checks = 0;

function removeHost() {
  while (registered.length) {
    setHostRegistration('remove', hostManifest, registered.at(-1));
    registered.pop();
  }
}

async function state(page, expected) {
  await page.locator(badge + '[data-state="' + expected + '"]').waitFor({ timeout: 5000 });
}

async function openDraft(page, text, readiness, location = url) {
  await page.goto(location);
  if (readiness) await state(page, readiness);
  const draft = page.getByRole('textbox', { name: 'Draft' });
  await draft.fill(text);
  return draft;
}

async function checkRequests(page, expected, trigger, label) {
  receiver.received.length = 0;
  const result = expected.length ? page.waitForResponse(
    (response) => new URL(response.url()).pathname.endsWith('/receive'), { timeout: 5000 },
  ) : null;
  await Promise.all([result, trigger()]);
  await pause(175);
  assert.deepEqual(receiver.received.map((entry) => entry.text), expected, label);
  checks++;
  console.log(label + ' — ' + expected.length + ' request(s)');
}

try {
  receiver = await startReceiver(url, {
    composer: new URL('../../fixtures/browser/chatgpt-composer.html', import.meta.url),
    scriptPolicy: "; script-src 'nonce-veilox-fixture'",
  });
  control = await chromium.launch({ channel: 'chromium' });
  const baseline = await control.newPage();
  for (const [name, submit] of twoSteps) {
    await openDraft(baseline, clean);
    await checkRequests(baseline, [clean], () => submit(baseline), name + ' / browser control');
  }
  await control.close();
  control = null;

  const copiedExtension = join(runDir, 'extension');
  await cp(extensionDir, copiedExtension, { recursive: true });
  const manifestPath = join(copiedExtension, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath));
  assert.deepEqual(manifest.content_scripts[0].matches, ['https://chatgpt.com/*']);
  manifest.content_scripts[0].matches = ['http://127.0.0.1/veilox-chatgpt/*'];
  await writeFile(manifestPath, JSON.stringify(manifest));
  await writeFile(join(copiedExtension, 'host-name.mjs'), 'export const hostName = ' + JSON.stringify(fixtureHost) + ';\n');
  await writeHostManifest(hostManifest, fixtureHost);
  for (const browser of hostBrowsers) {
    const registration = { browser, name: fixtureHost };
    setHostRegistration('test-install', hostManifest, registration);
    registered.push(registration);
  }

  context = await chromium.launchPersistentContext(join(runDir, 'profile'), {
    channel: 'chromium',
    args: ['--disable-extensions-except=' + copiedExtension, '--load-extension=' + copiedExtension],
    env: { ...process.env, VEILOX_STAGE2_DELAY_MS: '600' },
  });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 5000 });
  assert.equal(new URL(worker.url()).hostname, await extensionId());
  const page = await context.newPage();

  const cases = [
    { label: 'clean text and placeholder', text: clean, result: 'released', expected: [clean] },
    { label: 'API key', text: 'API_KEY=fixture-key-stage2-123', result: 'block' },
    { label: 'token in log', text: 'level=debug TOKEN=fixture-token-stage2-123', result: 'block' },
    { label: 'password', text: 'DB_PASSWORD=fixture-password-stage2-123', result: 'block' },
    { label: 'edit held', text: 'Contact demo@example.com', result: 'redact' },
    { label: 'size limit', text: 'x'.repeat(64 * 1024 + 1), result: 'too-large' },
    {
      label: 'change while checking', text: clean, result: 'stale',
      whileChecking: (draft) => draft.fill('Draft replaced'),
    },
    {
      label: 'change then restore', text: clean, result: 'stale',
      whileChecking: async (draft) => {
        await draft.fill('Draft replaced');
        await draft.fill(clean);
      },
    },
    {
      label: 'repeat and retained draft', text: clean, result: 'released', expected: [clean],
      whileChecking: (draft, submit) => submit(page),
      afterCheck: (submit) => submit(page),
    },
  ];
  for (const [name, submit] of twoSteps) {
    for (const test of cases) {
      const draft = await openDraft(page, test.text, 'ready');
      await checkRequests(page, test.expected ?? [], async () => {
        await submit(page);
        if (test.whileChecking) {
          await state(page, 'checking');
          await test.whileChecking(draft, submit);
        }
        await state(page, test.result);
        if (test.afterCheck) await test.afterCheck(submit);
        if (['block', 'redact', 'too-large'].includes(test.result)) {
          assert.equal(await draft.innerText(), test.text);
        }
      }, name + ' / ' + test.label);
    }
  }

  for (const [name, submit] of twoSteps) {
    const draft = await openDraft(page, clean, 'ready', url + '?textarea');
    await checkRequests(page, [clean], async () => {
      await submit(page);
      await state(page, 'checking');
      await draft.evaluate((textarea) => { textarea.defaultValue = 'A DOM default update'; });
      await state(page, 'released');
    }, name + ' / textarea default changes without editing the draft');
  }

  const edited = await openDraft(page, clean, 'ready');
  await checkRequests(page, [], async () => {
    await twoSteps[0][1](page);
    await state(page, 'checking');
    await page.evaluate(() => history.pushState(null, '', '?different-chat'));
    await state(page, 'stale');
  }, 'Send / route changed');

  await checkRequests(page, [], async () => {
    await edited.press('Shift+Enter');
    assert.equal(await page.locator(badge).getAttribute('data-state'), 'ready');
  }, 'Shift+Enter / leaves newline editing to the composer');

  const changed = await openDraft(page, clean, 'ready');
  await checkRequests(page, [], async () => {
    await page.getByRole('button', { name: 'Send' }).evaluate((button) => button.removeAttribute('data-testid'));
    await changed.press('Enter');
    await state(page, 'form-changed');
  }, 'Enter / unknown Send control');

  removeHost();
  for (const [name, submit] of twoSteps) {
    await openDraft(page, clean, 'offline');
    await checkRequests(page, [], async () => {
      await submit(page);
      await state(page, 'unavailable');
    }, name + ' / native host removed');
  }
  console.log(checks + ' Stage 2 receiver checks passed.');
} finally {
  try {
    await Promise.all([control?.close(), context?.close()]);
  } finally {
    try {
      removeHost();
    } finally {
      if (receiver) await new Promise((resolve, reject) => receiver.server.close((error) => error ? reject(error) : resolve()));
      const actual = await realpath(runDir);
      if (dirname(actual) !== temp || !basename(actual).startsWith('veilox-stage2-')) {
        throw new Error('Refusing to clean an unexpected fixture directory.');
      }
      await rm(actual, { recursive: true, force: true, maxRetries: 4 });
    }
  }
}
