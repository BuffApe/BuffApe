import { lstatSync, realpathSync } from 'node:fs';
import { join, posix } from 'node:path';
import type { MergeGit } from './change-merge.ts';

/** The two reads of the disk a path needs; tests swap them. */
export interface Probe {
  real(path: string): string;
  file(path: string): boolean;
}
const disk: Probe = {
  real: (path) => realpathSync.native(path),
  file: (path) => lstatSync(path).isFile(),
};

/**
 * Exact, case included: the file's real path and the checkout's both come from
 * `realpathSync.native`, which spells each folder as the disk does, and a case-sensitive Windows
 * folder can hold the checkout `repo` beside an outside twin `Repo`. Any other spelling keeps the
 * line.
 */
export const same = (a: string, b: string) => {
  const norm = (path: string) => path.replaceAll('\\', '/').replace(/^\/\/\?\//, '');
  return norm(a) === norm(b);
};

/**
 * Whether `path` (under the checkout `top`, whose own real path is `real`) is a plain file reached
 * without a link: its real path is the checkout's real path plus the same path. The real path
 * resolves every kind of link at once, a symlink, a junction (a drive-letter one or one that names a
 * `\\?\Volume{...}` path, which `lstat` calls an ordinary folder) and any other reparse point, so
 * no part-by-part `lstat` walk is kept. Anything unreadable is not plain.
 */
function plain(top: string, real: string, path: string, probe: Probe): boolean {
  try {
    const file = join(top, path);
    return probe.file(file) && same(probe.real(file), join(real, path));
  } catch {
    return false;
  }
}

/**
 * What `git status --porcelain=v1 --untracked-files=all` lists once the studio's own leftovers are
 * set aside: untracked files in the snapshot folders its Prototype save leaves behind on purpose,
 * `<product>/prototype/snapshots/<commit>/**` (any commit-named folder, the latest included). An
 * untracked path is in no commit, so it never travels with the merge; a platform that makes the
 * final write of a delegated merge must keep Git's refusal to overwrite an untracked file, as the
 * merge's own promotion does. Only `?? ` lines of that exact shape are set aside; a tracked change,
 * a rename, a conflict, another untracked file or a path outside the product root stays. Git for
 * Windows lists the files beneath a junction as ordinary paths, so each one must also be a plain
 * file (see `plain`); a failure keeps the line, and the merge stops. `top()` (the checkout's top
 * folder) is read at most once per status. Without `offset` (the product root's path in the
 * repository, empty at the top) nothing is set aside.
 */
export function leftovers(
  status: string,
  offset: string | undefined,
  top: () => string,
  probe: Probe = disk,
): string {
  if (offset === undefined) return status;
  const prefix = offset.replaceAll('\\', '/').replace(/^\/+|\/+$/g, '');
  const folder = `${prefix ? `${prefix}/` : ''}prototype/snapshots/`;
  // A commit name: 7 hex to a full SHA-1 (40) or SHA-256 (64) object id.
  const shape = /^[0-9a-f]{7,64}\/[^/"][^"]*$/;
  let base: { top: string; real: string } | null | undefined;
  const checkout = () => {
    if (base !== undefined) return base;
    try {
      const path = top();
      base = { top: path, real: probe.real(path) };
    } catch {
      base = null;
    }
    return base;
  };
  return status
    .split('\n')
    .filter((line) => {
      if (!line.trim()) return false;
      const path = line.startsWith('?? ') ? line.slice(3) : '';
      if (!path.startsWith(folder) || !shape.test(path.slice(folder.length))) return true;
      const where = checkout();
      return !where || !plain(where.top, where.real, path, probe);
    })
    .join('\n');
}

/**
 * Whether a checkout has work Git would lose or mix into a merge. Give `offset` only where a
 * merge reads the checkout: without it every untracked file counts, as a worktree's removal needs.
 */
export async function dirty(path: string, git: MergeGit, offset?: string) {
  return Boolean(await dirtyStatus(path, git, offset));
}

export const statusArgs = ['status', '--porcelain=v1', '--untracked-files=all'];

export async function dirtyStatus(path: string, git: MergeGit, offset?: string) {
  const status = await git(path, statusArgs);
  if (offset === undefined || !status) return status;
  const top = status.includes('?? ') ? await git(path, ['rev-parse', '--show-toplevel']) : '';
  return leftovers(status, offset, () => top);
}

/** Count distinct paths in the same porcelain snapshot that refused the merge. */
export function dirtyPaths(status: string): string[] {
  const files = new Set<string>();
  for (const line of status.split('\n')) {
    if (!line) continue;
    // Merge Git readers may trim the leading space of the first unstaged entry.
    const code = /^([ MADRCUT?!]{2}|[MADRCUT?!]) /.exec(line)?.[0] ?? '';
    const entry = line.slice(code.length);
    // Git quotes a rename's source when it contains spaces, including the separator itself.
    files.add(/[RC]/.test(code) ? entry.replace(/^("(?:[^"\\]|\\.)*"|\S+) -> /u, '') : entry);
  }
  return [...files].map(unquoteStatusPath);
}

function unquoteStatusPath(file: string) {
  if (!file.startsWith('"')) return file;
  const parts = file.slice(1, -1).match(/[^\\]+|\\(?:[0-7]{3}|.)/gu) ?? [];
  return Buffer.concat(
    parts.map((part) => {
      if (!part.startsWith('\\')) return Buffer.from(part);
      const escaped = part.slice(1);
      if (escaped.length === 3) return Buffer.from([Number.parseInt(escaped, 8)]);
      const control = 'abtnvfr'.indexOf(escaped);
      return control < 0 ? Buffer.from(escaped) : Buffer.from([7 + control]);
    }),
  ).toString();
}

/** Count and save use the same paths, with the studio's own files set aside. */
export async function unsavedPaths(path: string, offset: string, git: MergeGit) {
  const ape = posix.join(offset.replaceAll('\\', '/'), '.ape');
  const args = [...statusArgs, '--no-renames', '--ignore-submodules=none'];
  const entries = (await git(path, [...args, '-z'])).split('\0').filter(Boolean);
  const snapshots = new Set<string>();
  if (entries.some((entry) => entry.startsWith('?? '))) {
    // Match the shared dirty check's quoted status before excluding any raw path.
    const status = await git(path, args);
    for (const line of status.split('\n')) snapshots.add(line);
    for (const line of leftovers(status, offset, () => path).split('\n')) snapshots.delete(line);
  }
  const files = new Set<string>();
  for (const entry of entries) {
    const file = entry.slice(3);
    if (!snapshots.has(entry) && file !== ape && !file.startsWith(`${ape}/`)) files.add(file);
  }
  return [...files];
}
