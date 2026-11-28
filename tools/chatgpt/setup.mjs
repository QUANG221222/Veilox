import { execFileSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extensionDir, root, setHostRegistration, writeHostManifest } from './native-host.mjs';

const target = fileURLToPath(new URL('../../target/', import.meta.url));
const manifest = join(target, 'veilox-stage2-host.json');

try {
  if (process.platform !== 'win32') throw new Error('The Stage 2 Chrome pilot currently supports Windows.');
  const operation = process.argv[2];
  if (operation === 'remove') {
    setHostRegistration('remove', manifest);
    console.log('VEILOX host removed. Disable or remove VEILOX for ChatGPT on chrome://extensions.');
  } else if (operation === 'install') {
    const cargo = join(process.env.CARGO_HOME || join(homedir(), '.cargo'), 'bin');
    try {
      execFileSync('cargo', ['build', '--locked', '-p', 'veilox-native-host', '--target-dir', target], {
        cwd: root,
        stdio: 'inherit',
        env: { ...process.env, PATH: [process.env.PATH, cargo].filter(Boolean).join(delimiter) },
      });
    } catch (error) {
      if (error.code === 'ENOENT') throw new Error('Cargo was not found. Install Rust with rustup and retry.');
      throw error;
    }
    await mkdir(dirname(manifest), { recursive: true });
    await writeHostManifest(manifest);
    setHostRegistration('install', manifest);
    console.log('Chrome: chrome://extensions → Developer mode → Load unpacked');
    console.log(extensionDir);
  } else {
    throw new Error('Use pnpm chatgpt:setup or pnpm chatgpt:remove.');
  }
} catch (error) {
  console.error(error.stderr?.toString().trim() || error.message);
  process.exitCode = 1;
}
