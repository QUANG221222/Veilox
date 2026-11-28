import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { access, cp, mkdtemp, readFile, realpath, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright';
import { startReceiver } from '../../fixtures/browser/receiver.mjs';
import { startDesktop } from './desktop-runtime.mjs';
import { measureBrowser } from '../../benchmarks/run.mjs';
import {
  executable, extensionDir, extensionId, setHostRegistration, supportedPlatform, writeHostManifest,
} from '../../tools/chatgpt/native-host.mjs';

const benchmark = process.argv.includes('--benchmark');
const management = process.argv.includes('--management');
if (!supportedPlatform || (management && process.platform !== 'win32')) {
  throw new Error(management ? 'The full desktop integration requires Windows WebView2.' : 'The Chrome fixture supports Windows and macOS.');
}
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
const profile = join(runDir, 'profile');
const hostManifest = join(runDir, 'host.json');
const database = join(runDir, 'test.sqlite3');
const marker = join(runDir, 'inspection-started');
const afterMarker = join(runDir, 'decision-recorded');
const holdFile = afterMarker + '.hold';
const registered = [];
let receiver;
let control;
let context;
let desktop;
let checks = 0;
const browserDiagnostics = [];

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

async function runManagementChecks(page, worker) {
  await worker.evaluate(() => {
    const sendNative = chrome.runtime.sendNativeMessage.bind(chrome.runtime);
    globalThis.veiloxFixtureReplies = [];
    chrome.runtime.sendNativeMessage = async (host, request) => {
      const reply = await sendNative(host, request);
      globalThis.veiloxFixtureReplies.push({
        kind: request.kind,
        status: reply.status,
        action: reply.action,
        at: performance.now(),
      });
      return reply;
    };
  });
  desktop = await startDesktop(runDir, database);
  const app = desktop.page;
  await app.getByText('Set up Chrome protection', { exact: true }).click();
  await app.getByText('pnpm chatgpt:setup', { exact: true }).waitFor();
  await app.getByRole('button', { name: 'Open playground', exact: true }).click();
  const text = 'Review this for storage-only-fixture@example.com.';
  const desktopCredential = 'TOKEN=fixture-stage3-desktop-only-token';
  await app.getByLabel('Draft text').fill(text);
  await app.getByRole('button', { name: 'Inspect draft' }).click();
  await app.getByText('Review the verified replacement below.').waitFor();
  await app.getByLabel('Draft text').fill(desktopCredential);
  await app.getByRole('button', { name: 'Inspect draft' }).click();
  await app.getByText('Edit the original text before sharing it.').waitFor();
  await app.getByRole('button', { name: 'Management' }).click();
  const emailAction = app.getByLabel('Email addresses');
  const save = app.getByRole('button', { name: 'Save policy' });
  await app.getByRole('cell', { name: 'Desktop' }).first().waitFor();

  async function forget(path) {
    await unlink(path).catch((error) => { if (error.code !== 'ENOENT') throw error; });
  }

  const privateMarkers = [
    text, 'storage-only-fixture@example.com', '[REDACTED_EMAIL]', clean,
    'fixture-key-stage2-123', 'fixture-token-stage2-123', 'fixture-password-stage2-123',
    'fixture-stage3-desktop-only-token',
  ];
  const installedExtensionId = await extensionId();
  const launchNative = (body, frameLength = body.length) => {
    const frame = Buffer.alloc(4);
    frame.writeUInt32LE(frameLength);
    const child = spawnSync(executable, ['chrome-extension://' + installedExtensionId + '/'], {
      env: { ...process.env, VEILOX_FIXTURE_DATABASE: database },
      input: Buffer.concat([frame, body]),
      windowsHide: true,
      timeout: 5000,
    });
    if (child.error) throw child.error;
    for (const secret of privateMarkers) {
      assert.equal(child.stdout.includes(secret), false, 'native replies omit private data');
      assert.equal(child.stderr.includes(secret), false, 'native diagnostics omit private data');
    }
    return child;
  };
  const native = (request) => {
    const child = launchNative(Buffer.from(JSON.stringify(request)));
    assert.equal(child.status, 0, 'test host exits cleanly');
    assert.equal(child.stdout.readUInt32LE(), child.stdout.length - 4);
    return JSON.parse(child.stdout.subarray(4));
  };
  const malformed = launchNative(Buffer.from(text), Buffer.byteLength(text) + 10);
  assert.equal(malformed.status, 1);
  assert.equal(malformed.stdout.length, 0);
  assert.equal(malformed.stderr.toString().trim(), 'VEILOX native host could not complete a frame.');
  const ready = native({ version: 3, kind: 'hello', id: 'privacy-hello' });
  assert.equal(ready.status, 'ready');
  const result = native({
    version: 3, kind: 'inspect', id: 'privacy-inspect', policyRevision: ready.policyRevision, text,
  });
  assert.equal(result.action, 'redact');

  for (const [name, submit] of twoSteps) {
    for (const [checkpoint, label] of [[marker, 'during inspection'], [afterMarker, 'after native decision']]) {
      const before = await emailAction.inputValue();
      await emailAction.selectOption(before === 'block' ? 'redact' : 'block');
      const draft = await openDraft(page, clean, 'ready');
      await forget(checkpoint);
      const arm = checkpoint + '.hold';
      const resume = checkpoint + '.resume';
      await forget(resume);
      await writeFile(arm, 'policy');
      await checkRequests(page, [], async () => {
        await submit(page);
        await waitForMarker(checkpoint);
        await save.click();
        await app.getByText('Policy saved.', { exact: true }).waitFor();
        await writeFile(resume, '');
        await state(page, 'policy-changed');
        assert.equal(await draft.innerText(), clean);
      }, name + ' / desktop policy changed ' + label);
      await forget(arm);
      await forget(resume);
    }
    await checkRequests(page, [clean], async () => {
      await submit(page);
      await state(page, 'released');
    }, name + ' / retry under current desktop policy');
  }

  await emailAction.selectOption('block');
  await save.click();
  await app.getByText('Policy saved.', { exact: true }).waitFor();
  const currentRevision = await app.getByText(/^Revision \d+$/).textContent();
  for (const [name, submit] of twoSteps) {
    const draft = await openDraft(page, text, 'ready');
    await checkRequests(page, [], async () => {
      await submit(page);
      await state(page, 'block');
      assert.match(await page.locator(badge).textContent(), /email/);
      assert.equal(await draft.innerText(), text);
    }, name + ' / saved email policy blocks');

    await openDraft(page, clean, 'ready');
    await forget(afterMarker);
    await writeFile(holdFile, 'timeout');
    await checkRequests(page, [], async () => {
      await submit(page);
      await waitForMarker(afterMarker);
      await state(page, 'unavailable');
      await pause(1500);
      await state(page, 'unavailable');
    }, name + ' / delayed Allow expires');
    await forget(holdFile);

    await openDraft(page, clean, 'ready');
    await forget(marker);
    await worker.evaluate(() => { globalThis.veiloxFixtureReplies.length = 0; });
    await checkRequests(page, [], async () => {
      await submit(page);
      await waitForMarker(marker);
      // Keep the fixture renderer busy after interception while the native reply arrives.
      await page.evaluate(() => {
        const until = performance.now() + 2700;
        while (performance.now() < until) { /* preserve the delayed renderer */ }
      });
      await state(page, 'unavailable');
      const replies = await worker.evaluate(() => globalThis.veiloxFixtureReplies);
      assert.deepEqual(replies.map(({ kind, status, action }) => [kind, status, action]), [
        ['hello', 'ready', undefined],
        ['inspect', 'ok', 'allow'],
        ['hello', 'ready', undefined],
      ]);
      assert.ok(replies[2].at - replies[0].at < 2200, 'worker received Allow within its budget');
    }, name + ' / renderer cannot release a late result');
  }

  async function waitForMarker(checkpoint) {
    const until = Date.now() + 3500;
    while (!(await access(checkpoint).then(() => true, () => false))) {
      if (Date.now() >= until) throw new Error('Native fixture checkpoint did not arrive.');
      await pause(10);
    }
  }

  await app.getByRole('button', { name: 'Refresh' }).click();
  await app.getByRole('cell', { name: 'Chrome' }).first().waitFor();
  const disk = await readFile(database);
  for (const privateMarker of privateMarkers) {
    assert.equal(disk.includes(privateMarker), false, 'decision storage omits draft and replacement data');
    assert.equal(browserDiagnostics.some((line) => line.includes(privateMarker)), false, 'browser diagnostics omit private data');
    assert.equal(desktop.diagnostics().some((stream) => stream.includes(privateMarker)), false, 'desktop diagnostics omit private data');
  }
  await app.getByRole('button', { name: 'Clear history' }).click();
  await app.getByRole('button', { name: 'Keep history' }).click();
  await app.getByRole('cell', { name: 'Desktop' }).first().waitFor();
  await app.getByRole('button', { name: 'Clear history' }).click();
  await app.getByRole('button', { name: 'Delete records' }).click();
  await app.getByText('No local decisions recorded.').waitFor();
  await desktop.close();
  desktop = await startDesktop(runDir, database);
  await desktop.page.getByRole('button', { name: 'Management' }).click();
  await desktop.page.getByText('No local decisions recorded.').waitFor();
  await desktop.page.getByText(currentRevision, { exact: true }).waitFor();
  assert.equal(await desktop.page.getByLabel('Email addresses').inputValue(), 'block');
  console.log('Desktop IPC / local metadata, purge and policy revision persist across restart.');
}

async function runFixture() {
  receiver = await startReceiver(url, {
    composer: new URL('../../fixtures/browser/chatgpt-composer.html', import.meta.url),
    scriptPolicy: "; script-src 'nonce-veilox-fixture'",
  });
  if (!benchmark) {
    control = await chromium.launch({ channel: 'chromium' });
    const baseline = await control.newPage();
    for (const [name, submit] of twoSteps) {
      await openDraft(baseline, clean);
      await checkRequests(baseline, [clean], () => submit(baseline), name + ' / browser control');
    }
    await control.close();
    control = null;
  }

  const copiedExtension = join(runDir, 'extension');
  await cp(extensionDir, copiedExtension, { recursive: true });
  const manifestPath = join(copiedExtension, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath));
  assert.deepEqual(manifest.content_scripts[0].matches, ['https://chatgpt.com/*']);
  manifest.content_scripts[0].matches = ['http://127.0.0.1/veilox-chatgpt/*'];
  await writeFile(manifestPath, JSON.stringify(manifest));
  await writeFile(join(copiedExtension, 'host-name.mjs'), 'export const hostName = ' + JSON.stringify(fixtureHost) + ';\n');
  await writeHostManifest(hostManifest, fixtureHost);
  const registrations = process.platform === 'darwin'
    ? [{ name: fixtureHost, profile }]
    : hostBrowsers.map((browser) => ({ browser, name: fixtureHost }));
  for (const registration of registrations) {
    setHostRegistration('test-install', hostManifest, registration);
    registered.push(registration);
  }

  context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    args: ['--disable-extensions-except=' + copiedExtension, '--load-extension=' + copiedExtension],
    env: {
      ...process.env,
      VEILOX_STAGE2_DELAY_MS: benchmark ? '0' : management ? '900' : '600',
      VEILOX_FIXTURE_DATABASE: database,
      ...(management ? {
        VEILOX_FIXTURE_INSPECTION_MARKER: marker,
        VEILOX_FIXTURE_DECISION_MARKER: afterMarker,
      } : {}),
    },
  });
  if (management) context.on('console', (message) => browserDiagnostics.push(message.text()));
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 5000 });
  assert.equal(new URL(worker.url()).hostname, await extensionId());
  if (benchmark) {
    await measureBrowser(context, receiver, openDraft, twoSteps, badge);
    return;
  }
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
      label: 'route changes then returns', text: clean, result: 'stale',
      whileChecking: (draft) => draft.evaluate(() => {
        const original = location.href;
        history.pushState(null, '', '?different-chat');
        history.replaceState(null, '', original);
      }),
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

  if (management) await runManagementChecks(page, worker);

  removeHost();
  for (const [name, submit] of twoSteps) {
    await openDraft(page, clean, 'offline');
    await checkRequests(page, [], async () => {
      await submit(page);
      await state(page, 'unavailable');
    }, name + ' / native host removed');
  }
  console.log(checks + ' browser receiver checks passed.');
}

try {
  await runFixture();
} finally {
  try {
    await Promise.all([control?.close(), context?.close(), desktop?.close()]);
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
