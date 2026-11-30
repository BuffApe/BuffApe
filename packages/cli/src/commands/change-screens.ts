import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { changeNeedsPrototype } from '@buffcore/contracts/workbench';
import { readChange } from './change-file.ts';

const exec = promisify(execFile);
const git = async (root: string, args: string[]) =>
  (
    await exec('git', ['--no-optional-locks', ...args], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1' },
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
    })
  ).stdout;
const MAIN = 'refs/heads/main';
const CHANGE_FILE = /^plan\/changes\/(C-\d{3,})-[^/]*\.md$/;
const VERSIONS = /^prototype\/versions\/(C-\d{3,})\.json$/;

/** The change whose gate a path decides: one of its change files, or its prototype versions. */
export const gateChange = (path: string) => (CHANGE_FILE.exec(path) ?? VERSIONS.exec(path))?.[1];

/** One row of a tree under plan/changes and prototype/versions. */
export interface TreeRow {
  mode: string;
  type: string;
  object: string;
  path: string;
}

/** The files a tree (main's, unless named) holds under plan/changes and prototype/versions. */
export async function readTree(root: string, tree = MAIN): Promise<TreeRow[]> {
  const listing = await git(root, [
    'ls-tree',
    '-r',
    '-z',
    tree,
    '--',
    './plan/changes/',
    './prototype/versions/',
  ]);
  return listing
    .split('\0')
    .filter(Boolean)
    .flatMap((row) => {
      const read = /^(\d+) (\w+) ([0-9a-f]+)\t(.+)$/s.exec(row);
      return read
        ? [{ mode: read[1], type: read[2], object: read[3], path: read[4] } as TreeRow]
        : [];
    });
}

export type Verdict = 'needs' | 'waived' | 'unreadable';

/** The one reading of a change file for the gate: the header reader, then the rule. */
export function declaredVerdict(name: string, text: string, change: string): Verdict {
  const read = readChange(name, text);
  if ('field' in read || read.id !== change) return 'unreadable';
  return changeNeedsPrototype(read) ? 'needs' : 'waived';
}

/**
 * What a tree's rows (readTree) say a change needs. Only one plain change file whose header waives
 * the prototype, for a change with no prototype versions, waives it: no file, two, a symlink or a
 * file under a linked folder need it. A failed read throws.
 */
export async function treeVerdict(
  root: string,
  change: string,
  rows: readonly TreeRow[],
): Promise<Verdict> {
  // A change that has prototype versions has screens.
  if (rows.some((row) => VERSIONS.exec(row.path)?.[1] === change)) return 'needs';
  const files = rows.filter((row) => CHANGE_FILE.exec(row.path)?.[1] === change);
  const [only] = files;
  if (files.length !== 1 || !only || only.type !== 'blob') return 'needs';
  if (!['100644', '100755'].includes(only.mode)) return 'needs';
  const text = await git(root, ['cat-file', 'blob', only.object]);
  return declaredVerdict(only.path.slice('plan/changes/'.length), text, change);
}

/** `ask` for each item, four at a time: each is a Git process, slow to start on Windows. */
export async function fourAtATime<T, R>(items: readonly T[], ask: (item: T) => Promise<R>) {
  const answers: R[] = [];
  for (let at = 0; at < items.length; at += 4)
    answers.push(...(await Promise.all(items.slice(at, at + 4).map(ask))));
  return answers;
}

/**
 * Whether coding this change needs its approved prototype. Like main's approval policy, the
 * declaration counts only as committed on main (never the working tree or a change branch, which
 * an agent can write), read by treeVerdict; prototype versions in the working tree need it too,
 * and a failed read fails closed. `rows` is main's listing, shared when several are asked at once.
 */
export async function needsPrototype(
  root: string,
  change: string,
  rows?: readonly TreeRow[],
): Promise<boolean> {
  try {
    if (!/^C-\d{3,}$/.test(change)) return true;
    if (existsSync(join(root, 'prototype', 'versions', `${change}.json`))) return true;
    return (await treeVerdict(root, change, rows ?? (await readTree(root)))) !== 'waived';
  } catch {
    return true;
  }
}
