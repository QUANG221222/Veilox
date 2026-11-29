import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

export async function startDesktop(runDir, database, { ollamaPort } = {}) {
  const executable = fileURLToPath(new URL('../../apps/desktop/src-tauri/target/debug/veilox-desktop.exe', import.meta.url));
  await access(executable).catch(() => {
    throw new Error('Build the desktop first with pnpm build --debug --no-bundle -- --locked.');
  });

  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const { port } = reservation.address();
  await new Promise((resolve, reject) => reservation.close((error) => error ? reject(error) : resolve()));
  const endpoint = 'http://127.0.0.1:' + port;
  const profile = await mkdtemp(join(runDir, 'webview-profile-'));
  const child = spawn(executable, [], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      VEILOX_FIXTURE_DATABASE: database,
      ...(ollamaPort === undefined ? {} : { VEILOX_FIXTURE_OLLAMA_PORT: String(ollamaPort) }),
      WEBVIEW2_USER_DATA_FOLDER: profile,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-address=127.0.0.1 --remote-debugging-port=' + port,
    },
  });
  const diagnostics = [[], [], []];
  child.stdout.on('data', (data) => diagnostics[0].push(data));
  child.stderr.on('data', (data) => diagnostics[1].push(data));
  let failed;
  child.on('error', (error) => { failed = error; });
  const closed = new Promise((resolve) => child.once('close', resolve));
  let browser;

  async function close() {
    try {
      await browser?.close();
    } finally {
      if (child.exitCode === null && child.pid) child.kill();
      await closed;
    }
  }

  try {
    const readyBy = Date.now() + 40000;
    let answered = false;
    while (true) {
      if (failed) throw failed;
      if (child.exitCode !== null) throw new Error('VEILOX desktop exited before opening a WebView.');
      const result = await fetch(endpoint + '/json/list', { signal: AbortSignal.timeout(250) }).catch(() => null);
      const targets = result?.ok ? await result.json() : [];
      answered ||= Boolean(result?.ok);
      if (targets.some(({ url }) => /^https?:\/\/tauri\.localhost(?:\/|$)/.test(url))) break;
      if (Date.now() >= readyBy) {
        throw new Error('Timed out waiting for the isolated VEILOX WebView. CDP HTTP ready: ' + answered);
      }
      await pause(100);
    }
    browser = await chromium.connectOverCDP(endpoint);
    for (let remaining = 50; remaining > 0; remaining--) {
      const page = browser.contexts().flatMap((context) => context.pages())
        .find((candidate) => /^https?:\/\/tauri\.localhost(?:\/|$)/.test(candidate.url()));
      if (page) {
        page.on('console', (message) => diagnostics[2].push(Buffer.from(message.text() + '\n')));
        return { close, page, diagnostics: () => diagnostics.map((chunks) => Buffer.concat(chunks).toString()) };
      }
      await pause(100);
    }
    throw new Error('VEILOX WebView target was not available.');
  } catch (error) {
    await close();
    throw error;
  }
}
