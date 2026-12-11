// Record's clean copy of the commit, in a fresh folder of the system's temp folder (mode 0700): every
// blob of its tree as `git cat-file` stores it (no filters, nothing from the working tree). Each path
// the child (`record-look-child.ts`) can load or read, its source of truth, and the outcome:
//
// | Path                                         | Source of truth                | Outcome                            |
// |----------------------------------------------|--------------------------------|------------------------------------|
// | 1. a file the commit tracks                  | the copy's blob                | loaded from the copy; a file read  |
// |                                              |                                | with `fs` outside the copy (the    |
// |                                              |                                | real checkout included): not proved|
// | 2. a workspace package (a node_modules entry | the copy's folder at the same  | the entry links there; a module    |
// |    linking to a folder of the repository)    | repository path                | the child's own thread loads from  |
// |                                              |                                | the real checkout is refused       |
// |                                              |                                | (lookMismatch); a Worker thread's  |
// |                                              |                                | loads are not seen                 |
// | 3. an installed package: anything under a    | the installed folder           | linked and trusted as installed,   |
// |    node_modules folder that holds no file    | (real node_modules, the store) | whoever wrote it (a named limit)   |
// |    the commit tracks                         |                                |                                    |
// | 4. outside the repository, no node_modules   | none                           | a module the child's thread loads: |
// |    (an absolute path, home, temp)            |                                | refused; an `fs` read: not proved  |
// | 5. ignored or untracked in the repository    | none                           | absent in the copy: the read fails |
//
// So each node_modules folder beside a committed package.json is a real folder of links (junctions
// on Windows): rows 2 and 3, and nothing else. A commit over COPY_LIMITS, or whose paths are not the
// same files on every disk (`record-look-paths.ts`), is not copied; each file is created exclusively
// (`wx`). Copies a stopped Record left are removed after an hour. Links are always removed one by
// one, never through, before the copy is; removing never changes Record's answer.
import { spawn } from 'node:child_process';
import type { Dirent } from 'node:fs';
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rm,
  rmdir,
  stat,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { safeGit } from '../git-safety.ts';
import { portablePaths } from './record-look-paths.ts';
import { git } from './report.ts';

export interface CleanCopy {
  /** The checkout's top folder, and the copy's. */
  top: string;
  dir: string;
  /** The product's root inside the copy. */
  product: string;
  /** The real folders of the installed packages linked in (row 3). */
  installed: string[];
}
interface Blob {
  oid: string;
  size: number;
  path: string;
}

const PREFIX = 'ape-record-copy-';
/** A commit past either is not copied (Record answers lookUnread). */
export const COPY_LIMITS = { files: 50_000, bytes: 1024 * 1024 * 1024 };
const BATCH_BYTES = 64 * 1024 * 1024;
const STALE_MS = 60 * 60 * 1000;

const inside = (folder: string, file: string) => {
  const path = relative(folder, file);
  return path !== '' && path.split(/[\\/]/)[0] !== '..' && !isAbsolute(path);
};

/**
 * `git`, given `input` when it reads one, read in full up to `max` bytes; replacement refs are not
 * followed. Its exit code is the answer: a pipe it closed before reading all the input (EPIPE, which
 * Linux reports for a git that is already done) is not an error of its own.
 */
export function readGit(top: string, args: string[], max: number, input?: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const git = safeGit(top, ['--no-replace-objects', ...args]);
    const child = spawn(git.file, git.args, {
      ...git.options,
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });
    const chunks: Buffer[] = [];
    let size = 0;
    child.stdout?.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > max) child.kill();
      else chunks.push(chunk);
    });
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 && size <= max ? resolve(Buffer.concat(chunks)) : reject(new Error('git')),
    );
    child.stdin?.on('error', () => {});
    child.stdin?.end(input);
  });
}

/**
 * The commit's files; a link or a submodule is not copied (what reads through one fails). A commit
 * whose paths are not the same files everywhere (`record-look-paths.ts`) is not copied at all.
 */
async function blobsOf(top: string, commit: string): Promise<Blob[]> {
  const out = await readGit(top, ['ls-tree', '-r', '-z', '-l', '--full-tree', commit], 1 << 28);
  const entries = out
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    .map((entry) => {
      const tab = entry.indexOf('\t');
      const [mode, type, oid, size] = entry.slice(0, tab).split(/ +/);
      return { mode, type, oid: oid ?? '', size: Number(size), path: entry.slice(tab + 1) };
    });
  if (!portablePaths(entries.map((entry) => entry.path))) throw new Error('Unportable paths');
  const blobs = entries.filter((entry) => entry.type === 'blob' && entry.mode !== '120000');
  const bytes = blobs.reduce((sum, blob) => sum + blob.size, 0);
  if (blobs.length > COPY_LIMITS.files || bytes > COPY_LIMITS.bytes) throw new Error('Too large');
  return blobs.map(({ oid, size, path }) => ({ oid, size, path }));
}

/** Write the blobs exactly as git stores them, in batches of about 64 MiB. */
async function writeBlobs(top: string, dir: string, blobs: Blob[]): Promise<void> {
  for (let start = 0, end = 0; start < blobs.length; start = end) {
    let bytes = 0;
    while (end < blobs.length && (end === start || bytes + (blobs[end]?.size ?? 0) <= BATCH_BYTES))
      bytes += blobs[end++]?.size ?? 0;
    const batch = blobs.slice(start, end);
    const input = `${batch.map((blob) => blob.oid).join('\n')}\n`;
    const out = await readGit(
      top,
      ['cat-file', '--batch'],
      bytes + 128 * batch.length + 1024,
      input,
    );
    const files: [string, Buffer][] = [];
    let at = 0;
    for (const blob of batch) {
      const line = out.indexOf(10, at);
      if (out.subarray(at, line).toString('utf8') !== `${blob.oid} blob ${blob.size}`)
        throw new Error('Unexpected blob');
      const file = join(dir, blob.path);
      if (!inside(dir, file)) throw new Error('A path outside the copy');
      files.push([file, out.subarray(line + 1, line + 1 + blob.size)]);
      at = line + 1 + blob.size + 1;
    }
    for (const folder of new Set(files.map(([file]) => dirname(file))))
      await mkdir(folder, { recursive: true });
    // Exclusive create: a second path the disk maps to a file already written fails (EEXIST).
    for (let i = 0; i < files.length; i += 64) {
      const writes = files
        .slice(i, i + 64)
        .map(([file, bytes]) => writeFile(file, bytes, { flag: 'wx' }));
      if ((await Promise.allSettled(writes)).some((write) => write.status === 'rejected'))
        throw new Error('A file written twice');
    }
  }
}

const link = (target: string, path: string) =>
  symlink(target, path, process.platform === 'win32' ? 'junction' : 'dir');

/**
 * One node_modules entry, by where its real folder is: a folder the commit holds (row 2) links to
 * the copy's, one the commit does not hold under a node_modules folder (row 3) to itself, anything
 * else (row 4) not at all.
 */
async function linkEntry(copy: CleanCopy, entry: string, path: string): Promise<void> {
  const target = await realpath(entry).catch(() => '');
  if (!target || !(await stat(target).catch(() => undefined))?.isDirectory()) return;
  const own = inside(copy.top, target) ? join(copy.dir, relative(copy.top, target)) : '';
  if (own && (await stat(own).catch(() => undefined))?.isDirectory()) return link(own, path);
  if (!target.split(/[\\/]/).includes('node_modules')) return;
  copy.installed.push(target);
  return link(target, path);
}

/** A real node_modules folder in the copy, entry by entry (a scope folder one level down). */
async function mirror(copy: CleanCopy, real: string, path: string): Promise<void> {
  await mkdir(path);
  for (const entry of await readdir(real, { withFileTypes: true })) {
    const from = join(real, entry.name);
    if (entry.name.startsWith('@') && entry.isDirectory())
      await mirror(copy, from, join(path, entry.name));
    else if (!entry.isFile()) await linkEntry(copy, from, join(path, entry.name));
  }
}

async function linkPackages(copy: CleanCopy, blobs: Blob[]): Promise<void> {
  for (const blob of blobs) {
    if (blob.path !== 'package.json' && !blob.path.endsWith('/package.json')) continue;
    const folder = blob.path.slice(0, -'package.json'.length);
    const real = join(copy.top, folder, 'node_modules');
    const path = join(copy.dir, folder, 'node_modules');
    if (!(await stat(real).catch(() => undefined))?.isDirectory()) continue;
    if (await lstat(path).catch(() => undefined)) continue;
    await mirror(copy, real, path);
  }
}

/** Every link under `dir`, by its own path (never through); false when one will not go. */
async function unlinkAll(dir: string): Promise<boolean> {
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory() && !(await unlinkAll(path))) return false;
    if (!entry.isSymbolicLink()) continue;
    const gone = await unlink(path).then(
      () => true,
      () =>
        rmdir(path).then(
          () => true,
          () => false,
        ),
    );
    if (!gone) return false;
  }
  return true;
}

/**
 * The links first, then the copy, retried; a failure leaves the (link-free) folder in the temp
 * folder and is not an error: a leftover temp folder is better than a package folder emptied, and
 * Record's answer does not depend on it.
 */
export async function removeCopy(dir: string): Promise<void> {
  try {
    if (await unlinkAll(dir))
      await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {}
}

/** Copies a killed Record left behind, older than an hour. */
async function removeStale(temp: string): Promise<void> {
  for (const name of await readdir(temp).catch(() => [])) {
    if (!name.startsWith(PREFIX)) continue;
    const info = await lstat(join(temp, name)).catch(() => undefined);
    if (info?.isDirectory() && Date.now() - info.mtimeMs > STALE_MS)
      await removeCopy(join(temp, name));
  }
}

/** The copy of `commit` for the checkout at `root`; removed again by `removeCopy(copy.dir)`. */
export async function cleanCopy(root: string, commit: string): Promise<CleanCopy> {
  const top = await realpath(git(root, ['rev-parse', '--show-toplevel']));
  const temp = await realpath(tmpdir());
  await removeStale(temp);
  const dir = await mkdtemp(join(temp, PREFIX));
  const product = join(dir, git(root, ['rev-parse', '--show-prefix']));
  const copy: CleanCopy = { top, dir, product, installed: [] };
  try {
    const blobs = await blobsOf(top, commit);
    await writeBlobs(top, dir, blobs);
    await mkdir(product, { recursive: true });
    await linkPackages(copy, blobs);
    return copy;
  } catch (error) {
    await removeCopy(dir);
    throw error;
  }
}

/** Whether every file the child loaded is the copy's (rows 1, 2) or an installed package's (row 3). */
export function loadedFromCopy(copy: CleanCopy, loaded: readonly string[]): boolean {
  return loaded.every(
    (file) => inside(copy.dir, file) || copy.installed.some((folder) => inside(folder, file)),
  );
}
