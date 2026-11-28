import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { hostName } from '../../apps/extension/stage-2/host-name.mjs';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const extensionDir = fileURLToPath(new URL('../../apps/extension/stage-2', import.meta.url));
export const executable = fileURLToPath(new URL('../../target/debug/veilox-native-host.exe', import.meta.url));

export async function extensionId() {
  const manifest = JSON.parse(await readFile(new URL('../../apps/extension/stage-2/manifest.json', import.meta.url)));
  const key = Buffer.from(manifest.key, 'base64');
  const hexId = createHash('sha256').update(key).digest('hex').slice(0, 32);
  return Array.from(hexId, (digit) => 'abcdefghijklmnop'[parseInt(digit, 16)]).join('');
}

export async function writeHostManifest(path, name = hostName) {
  await writeFile(path, JSON.stringify({
    name,
    description: 'VEILOX ChatGPT local inspection host',
    path: executable,
    type: 'stdio',
    allowed_origins: ['chrome-extension://' + await extensionId() + '/'],
  }, null, 2) + '\n');
}

export function setHostRegistration(operation, path, { browser = 'Chrome', name = hostName } = {}) {
  if (process.platform !== 'win32') throw new Error('The Stage 2 Chrome pilot currently supports Windows.');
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
    if ($env:VEILOX_REGISTRY_OPERATION -eq 'remove') {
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
