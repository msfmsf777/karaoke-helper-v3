// electron-builder afterPack hook: packs resources/python-runtime and resources/bin into their own archive, which the
// installer (build/installer.nsh) unpacks only on a normal install or when the archive's id changed, so in-app updates
// keep the ~600 MB runtime instead of rewriting it. Writes runtime-pack.nsh with the id and the archive path.
// The archive is cached by content id, so unchanged runtimes give the same bytes (and small differential downloads).
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { path7za } from '7zip-bin'; // MIT; already used by electron-builder

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const RUNTIME_DIRS = ['python-runtime', 'bin'];
const cacheDir = path.join(root, 'node_modules', '.cache', 'khelper-runtime-pack');

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const isDir = entry.isDirectory() || (entry.isSymbolicLink() && fs.statSync(full).isDirectory());
    if (isDir) out.push(...listFiles(full, base));
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

function runtimeId(resourcesDir) {
  const hash = crypto.createHash('sha256');
  for (const dir of RUNTIME_DIRS) {
    for (const rel of listFiles(path.join(resourcesDir, dir)).sort()) {
      hash.update(`${dir}/${rel}\0`);
      hash.update(fs.readFileSync(path.join(resourcesDir, dir, rel)));
    }
  }
  return hash.digest('hex').slice(0, 16);
}

// win-unpacked is packed without the runtime (it ships only in the archive above). Once the installer is built, copy
// the runtime in so the unpacked test build finds Python and the tools like an installed app does.
export function copyRuntimeToUnpacked(unpackedDir) {
  if (!fs.existsSync(unpackedDir)) return;
  for (const dir of RUNTIME_DIRS) {
    const target = path.join(unpackedDir, 'resources', dir);
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(path.join(root, 'resources', dir), target, { recursive: true });
  }
  console.log(`[runtime-pack] Copied ${RUNTIME_DIRS.join(' and ')} into ${path.relative(root, unpackedDir)}`);
}

export default async function runtimePack(context) {
  if (context?.electronPlatformName && context.electronPlatformName !== 'win32') return;
  const resourcesDir = path.join(root, 'resources');
  for (const dir of RUNTIME_DIRS) {
    if (!fs.existsSync(path.join(resourcesDir, dir))) throw new Error(`[runtime-pack] Missing resources/${dir}`);
  }
  const id = runtimeId(resourcesDir);
  const archive = path.join(cacheDir, `runtime-${id}.7z`);
  fs.mkdirSync(cacheDir, { recursive: true });
  if (fs.existsSync(archive)) {
    console.log(`[runtime-pack] Reusing ${path.basename(archive)}`);
  } else {
    for (const name of fs.readdirSync(cacheDir)) fs.rmSync(path.join(cacheDir, name), { force: true });
    console.log(`[runtime-pack] Packing ${RUNTIME_DIRS.join(' and ')} as ${path.basename(archive)}...`);
    const partial = `${archive}.partial`;
    const result = spawnSync(
      path7za,
      ['a', '-t7z', '-mx=7', '-mmt=on', partial, ...RUNTIME_DIRS.map((dir) => `${dir}${path.sep}`)],
      { cwd: resourcesDir, stdio: ['ignore', 'ignore', 'inherit'] },
    );
    if (result.status !== 0) {
      fs.rmSync(partial, { force: true });
      throw new Error(`[runtime-pack] 7za failed with exit code ${result.status}`);
    }
    fs.renameSync(partial, archive);
  }
  fs.writeFileSync(
    path.join(cacheDir, 'runtime-pack.nsh'),
    `!define KHELPER_RUNTIME_ID "${id}"\r\n!define KHELPER_RUNTIME_PACK "${archive}"\r\n`,
  );
}
