import { spawn, spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const frontend = new URL('./frontend/', import.meta.url);
const tauri = new URL('./src-tauri/', import.meta.url);
const args = process.argv.slice(2);

function configureCargo() {
  const cargoHome = process.env.CARGO_HOME || join(homedir(), '.cargo');
  const cargoBin = join(cargoHome, 'bin');
  const pathEntries = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  if (!pathEntries.includes(cargoBin)) {
    process.env.PATH = [...pathEntries, cargoBin].join(delimiter);
  }

  const cargo = spawnSync('cargo', ['--version'], { encoding: 'utf8', windowsHide: true });
  if (cargo.error?.code === 'ENOENT') {
    throw new Error('Cargo was not found. Install Rust with rustup (https://rustup.rs/), then rerun pnpm dev.');
  }
  if (cargo.error) throw cargo.error;
  if (cargo.status !== 0) {
    throw new Error(cargo.stderr.trim() || 'Cargo could not start. Check your rustup toolchain.');
  }
}

async function openDesktop() {
  const name = process.platform === 'win32' ? 'veilox-desktop.exe' : 'veilox-desktop';
  const executable = ['release', 'debug']
    .map((profile) => fileURLToPath(new URL(`target/${profile}/${name}`, tauri)))
    .map((path) => ({ path, stats: statSync(path, { throwIfNoEntry: false }) }))
    .filter(({ stats }) => stats?.isFile())
    .sort((first, second) => second.stats.mtimeMs - first.stats.mtimeMs)[0]?.path;

  if (!executable) {
    throw new Error('Desktop build missing. Run pnpm build before pnpm start.');
  }

  return new Promise((resolve, reject) => {
    const child = spawn(executable, { stdio: 'inherit', windowsHide: true });
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });
}

try {
  if (args[0] === 'open') {
    process.exitCode = await openDesktop();
  } else {
    if (args[0] === 'dev' || args[0] === 'build') configureCargo();
    const requireFromFrontend = createRequire(new URL('package.json', frontend));
    const { run } = requireFromFrontend('@tauri-apps/cli');
    process.env.TAURI_APP_PATH = fileURLToPath(tauri);
    process.env.TAURI_FRONTEND_PATH = fileURLToPath(frontend);
    if (args[0] === 'dev' && !process.env.CARGO_TARGET_DIR) {
      process.env.CARGO_TARGET_DIR = fileURLToPath(new URL('./target/dev/', tauri));
    }
    await run(args, 'pnpm --filter veilox-desktop tauri');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
