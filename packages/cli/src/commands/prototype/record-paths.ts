import { type GitRead, gitBytes } from './report.ts';

// The one rule for which committed files may change between a snapshot's source commit and HEAD
// without making the snapshot stale: a version's own records. Record (`snapshotSourceCommit`) and
// Approve (`inputs`) both call `changedOutsideRecords`, so they cannot drift. A look-alike
// (`prototype/snapshots-x/`, `plan/changes-x/`) is not a record: a folder needs its closing slash.
const FOLDERS = ['prototype/snapshots/', 'prototype/versions/', 'plan/changes/'];
const FILES = ['design/approval.json', 'plan/approvals.md'];

/**
 * The changed names (from `git diff --name-only -z`, relative to the repository root) that are not
 * records. `prefix` is `git rev-parse --show-prefix`: the product's folder in its repository, or ''.
 */
export function outsideRecords(changed: readonly string[], prefix: string): string[] {
  return changed.filter(
    (name) =>
      !FILES.some((file) => name === `${prefix}${file}`) &&
      !FOLDERS.some((folder) => name.startsWith(`${prefix}${folder}`)),
  );
}

/** Split `git diff --name-only -z` output into names. */
export const changedNames = (output: string): string[] => output.split('\0').filter(Boolean);

export const prefixArgs = ['rev-parse', '--show-prefix'];
export const changedArgs = (from: string, to: string) => [
  'diff',
  '--no-renames',
  '--ignore-submodules=none',
  '--name-only',
  '-z',
  from,
  to,
];

/**
 * The files that changed between two commits and are not the version's records. The one git read
 * both doors use: names are read untrimmed (a name may start with whitespace, as may the product's
 * folder), and a submodule's pointer is always compared, whatever `ignore` the repository sets.
 */
export function changedOutsideRecords(
  root: string,
  from: string,
  to: string,
  read?: GitRead,
): string[] {
  const text = (args: string[]) => gitBytes(root, args, read).toString('utf8');
  const prefix = text(prefixArgs).replace(/\r?\n$/, '');
  const diff = text(changedArgs(from, to));
  return outsideRecords(changedNames(diff), prefix);
}
