/**
 * The after-turn check's reading and writing of files: entries read with `lstat` only (bytes,
 * mode and kind), the walk for guarded files, the test that a path is safe to write, and putting
 * a path back. Never follows a link, never writes through one.
 */
import { createHash } from 'node:crypto';
import type { Dirent, Stats } from 'node:fs';
import {
  chmod,
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  rm,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { type Guard, studioRecord } from './turn-check-paths.ts';

/** What lay at a path: nothing, a file (bytes kept when small enough), a link, or a folder. */
export type Entry =
  | { kind: 'missing' }
  | { kind: 'file'; hash: string; mode: number; bytes?: Buffer }
  | { kind: 'link'; target: string; hash: string }
  | { kind: 'dir' };

export const MISSING: Entry = { kind: 'missing' };
const WINDOWS = process.platform === 'win32';
/** Windows and macOS keep one file per case-folded name. */
export const fold = (path: string) =>
  WINDOWS || process.platform === 'darwin' ? path.toLowerCase() : path;

const hashOf = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

export const fileEntry = (bytes: Buffer, mode: number, keep: boolean): Entry => ({
  kind: 'file',
  hash: hashOf(bytes),
  mode: mode & 0o777,
  ...(keep ? { bytes } : {}),
});

export const linkEntry = (target: string): Entry => ({
  kind: 'link',
  target,
  hash: hashOf(target),
});

export async function stat(path: string): Promise<Stats | undefined> {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** The entry at a path; a file's bytes kept when `keep` says so. */
export async function readEntry(
  path: string,
  keep: (size: number) => boolean = () => true,
): Promise<Entry> {
  const found = await stat(path);
  if (!found) return MISSING;
  if (found.isSymbolicLink()) return linkEntry(await readlink(path));
  if (found.isDirectory()) return { kind: 'dir' };
  if (!found.isFile()) return { kind: 'dir' }; // a socket or device: never written over
  return fileEntry(await readFile(path), found.mode, keep(found.size));
}

/** The executable bit (not on Windows, which has none) and read-only count as a change. */
const sameMode = (a: number, b: number) =>
  (a & 0o200) === (b & 0o200) && (WINDOWS || (a & 0o100) === (b & 0o100));

export function sameEntry(a: Entry, b: Entry): boolean {
  // Git for Windows checks a tracked link out as a file holding its target.
  if (WINDOWS && a.kind !== b.kind && a.kind !== 'missing' && b.kind !== 'missing')
    return (
      'hash' in a && 'hash' in b && a.hash === b.hash && (a.kind === 'link' || b.kind === 'link')
    );
  if (a.kind !== b.kind) return false;
  if (a.kind === 'file' && b.kind === 'file') return a.hash === b.hash && sameMode(a.mode, b.mode);
  if (a.kind === 'link' && b.kind === 'link') return a.target === b.target;
  return true;
}

/** What a path can be put back to: nothing, a file whose bytes were kept, or a link. */
export const restorable = (entry: Entry) =>
  entry.kind === 'missing' || entry.kind === 'link' || (entry.kind === 'file' && !!entry.bytes);

const SKIPPED = new Set(['.git', 'node_modules']);

export interface Walk {
  /** Guarded files, and links where a guarded file could be, by relative path. */
  files: Map<string, Entry>;
  /** Every link met on the walk: folded relative path to its spelling. */
  links: Map<string, string>;
}

/**
 * Walks `real` for guarded files, never into a link. Skips `.git`, `node_modules`, the folders in
 * `skip` and the studio's own records.
 */
export async function walk(real: string, skip: string[], guard: Guard): Promise<Walk> {
  const found: Walk = { files: new Map(), links: new Map() };
  const visit = async (folder: string) => {
    let items: Dirent[];
    try {
      items = await readdir(join(real, folder), { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error; // unreadable: the check cannot tell, so it fails closed
    }
    for (const item of items) {
      const path = folder ? `${folder}/${item.name}` : item.name;
      if (SKIPPED.has(item.name) || skip.some((s) => path.toLowerCase() === s)) continue;
      if (studioRecord(path)) continue;
      if (item.isSymbolicLink()) {
        found.links.set(fold(path), path);
        if (guard.link(path)) found.files.set(path, await readEntry(join(real, path)));
      } else if (item.isDirectory()) await visit(path);
      else if (guard.path(path)) found.files.set(path, await readEntry(join(real, path)));
    }
  };
  await visit('');
  return found;
}

/**
 * The first link at or above `path` below `real`, or undefined when every folder above it is a
 * real folder (or missing) and the path itself is not a link. A link the path held at the start,
 * and still holds, is allowed at the path itself.
 */
export async function blocker(real: string, path: string, start: Entry = MISSING) {
  const parts = path.split('/');
  let folder = real;
  for (const [index, part] of parts.entries()) {
    folder = join(folder, part);
    const found = await stat(folder);
    if (!found) return undefined;
    const name = parts.slice(0, index + 1).join('/');
    if (found.isSymbolicLink()) {
      const last = index === parts.length - 1;
      return last && start.kind === 'link' && sameEntry(start, await readEntry(folder))
        ? undefined
        : name;
    }
    if (!found.isDirectory()) return undefined; // a file in a folder's place is replaced
  }
  return undefined;
}

/**
 * The first link below `path` (not at it) when `path` is a real folder: git writes through it. A
 * file with more than one name (a hard link) at or below `path` counts too: git appends to some
 * files in place (a reflog), and the other name changes with it.
 */
export async function linkBelow(real: string, path: string): Promise<string | undefined> {
  const found = await stat(join(real, path));
  if (found?.isFile() && found.nlink > 1) return path;
  if (!found?.isDirectory()) return undefined;
  for (const item of await readdir(join(real, path), { withFileTypes: true })) {
    const below = `${path}/${item.name}`;
    const link = item.isSymbolicLink() ? below : await linkBelow(real, below);
    if (link) return link;
  }
  return undefined;
}

/** Removes a file or a real folder (never a link: `blocker` refused those first). */
async function remove(path: string, found: Stats): Promise<void> {
  if (found.isDirectory()) return rm(path, { recursive: true, force: true, maxRetries: 2 });
  try {
    await unlink(path);
  } catch (error) {
    if (!['EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
    await chmod(path, 0o666); // a read-only file on Windows
    await unlink(path);
  }
}

/**
 * Puts a path below `real` back to `entry`. The caller has run `blocker` on it: every folder above
 * is a real folder, so nothing is written through a link.
 */
export async function putBack(real: string, path: string, entry: Entry): Promise<void> {
  let folder = real;
  for (const part of path.split('/').slice(0, -1)) {
    folder = join(folder, part);
    const found = await stat(folder);
    if (found?.isDirectory()) continue;
    if (entry.kind === 'missing') return;
    if (found) await remove(folder, found);
    await mkdir(folder);
  }
  const target = join(real, path);
  const found = await stat(target);
  if (found) await remove(target, found);
  if (entry.kind === 'file' && entry.bytes) {
    await writeFile(target, entry.bytes, { flag: 'wx' });
    await chmod(target, entry.mode);
  } else if (entry.kind === 'link') {
    try {
      await symlink(entry.target, target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error;
      await writeFile(target, entry.target, { flag: 'wx' }); // as git checks a link out on Windows
    }
  }
}
