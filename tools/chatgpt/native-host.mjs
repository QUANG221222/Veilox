import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostName } from '../../apps/extension/stage-2/host-name.mjs';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const extensionDir = fileURLToPath(new URL('../../apps/extension/stage-2', import.meta.url));
const executableName = process.platform === 'win32' ? 'veilox-native-host.exe' : 'veilox-native-host';
export const executable = join(root, 'target', 'debug', executableName);
export const supportedPlatform = process.platform === 'win32' || process.platform === 'darwin';

export function extensionId() {
  const manifest = JSON.parse(readFileSync(new URL('../../apps/extension/stage-2/manifest.json', import.meta.url)));
  const key = Buffer.from(manifest.key, 'base64');
  const hexId = createHash('sha256').update(key).digest('hex').slice(0, 32);
  return Array.from(hexId, (digit) => 'abcdefghijklmnop'[parseInt(digit, 16)]).join('');
}

function hostManifest(name) {
  return JSON.stringify({
    name,
    description: 'VEILOX ChatGPT local inspection host',
    path: executable,
    type: 'stdio',
    allowed_origins: ['chrome-extension://' + extensionId() + '/'],
  }, null, 2) + '\n';
}

export async function writeHostManifest(path, name = hostName) {
  await writeFile(path, hostManifest(name));
}

function setMacRegistration(operation, browser, name, profile) {
  const browserFolder = browser === 'ChromeForTesting' ? 'Chrome for Testing' : 'Chrome';
  const userData = profile ?? join(homedir(), 'Library', 'Application Support', 'Google', browserFolder);
  const file = join(userData, 'NativeMessagingHosts', name + '.json');
  const desired = hostManifest(name);
  let current;
  try {
    current = readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (current !== undefined && (current !== desired || operation === 'test-install')) {
    throw new Error('VEILOX host registration already exists for another setup.');
  }
  if (operation === 'assert-installed') {
    if (current !== desired) throw new Error('VEILOX native host registration is missing.');
  } else if (operation === 'assert-absent') {
    if (current !== undefined) throw new Error('VEILOX native host is still registered.');
  } else if (operation === 'remove') {
    if (current !== undefined) unlinkSync(file);
  } else if (current === undefined) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, desired, { flag: 'wx', mode: 0o600 });
  }
}

export function setHostRegistration(operation, path, { browser = 'Chrome', name = hostName, profile } = {}) {
  if (process.platform === 'darwin') {
    setMacRegistration(operation, browser, name, profile);
    return;
  }
  if (process.platform !== 'win32') throw new Error('The Chrome pilot supports Windows and macOS.');
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', String.raw`
    $ErrorActionPreference = 'Stop'
    $registry = [Microsoft.Win32.Registry]::CurrentUser
    $key = $env:VEILOX_REGISTRY_KEY
    $expected = $env:VEILOX_REGISTRY_MANIFEST
    $entry = $registry.OpenSubKey($key, $true)
    if ($entry) {
      try {
        $current = $entry.GetValue('')
        if ($current -cne $expected -or $env:VEILOX_REGISTRY_OPERATION -eq 'test-install') {
          throw 'VEILOX host registration already exists for another setup.'
        }
      } finally { $entry.Dispose() }
    }
    if ($env:VEILOX_REGISTRY_OPERATION -eq 'assert-installed') {
      if (-not $entry) { throw 'VEILOX native host registration is missing.' }
    } elseif ($env:VEILOX_REGISTRY_OPERATION -eq 'assert-absent') {
      if ($entry) { throw 'VEILOX native host is still registered.' }
    } elseif ($env:VEILOX_REGISTRY_OPERATION -eq 'remove') {
      if ($entry) { $registry.DeleteSubKey($key) }
    } else {
      $entry = $registry.CreateSubKey($key)
      try {
        $entry.SetValue('', $expected, [Microsoft.Win32.RegistryValueKind]::String)
      } finally { $entry.Dispose() }
    }
  `], {
    windowsHide: true,
    env: {
      ...process.env,
      VEILOX_REGISTRY_KEY: 'Software\\Google\\' + browser + '\\NativeMessagingHosts\\' + name,
      VEILOX_REGISTRY_MANIFEST: path,
      VEILOX_REGISTRY_OPERATION: operation,
    },
  });
}

export function checkManifest(text, name = hostName) {
  if (text !== hostManifest(name)) throw new Error('VEILOX registered manifest does not match this checkout.');
}
