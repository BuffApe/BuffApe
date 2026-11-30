import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { t } from './messages.ts';
import { git, gitBytes, shortCommit, unsavedEntries } from './report.ts';
import type { SnapshotProgressSource } from './snapshot-progress.ts';
import { snapshotProgressDirectory } from './validation.ts';

export class SnapshotCheckoutChanged extends Error {
  readonly before: string;
  readonly after: string;
  constructor(before: string, after: string) {
    super(t('prototype.checkoutChanged', { before, after }));
    this.before = before;
    this.after = after;
  }
}

function workingFile(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return '';
  if (stat.isSymbolicLink()) return `link:${readlinkSync(path)}`;
  if (!stat.isFile()) throw new Error();
  return `${stat.mode}:${createHash('sha256').update(readFileSync(path)).digest('hex')}`;
}

/** Include staged blobs and the bytes of changed and new files, even when Git's status is the same. */
function sourceHash(top: string, output: string) {
  const entries = unsavedEntries(top, output);
  const hash = createHash('sha256');
  if (entries.some((entry) => !entry.startsWith('?? ') && entry[0] !== ' '))
    hash.update(gitBytes(top, ['diff', '--cached', '--raw', '--no-abbrev', '--no-renames', '-z']));
  for (const entry of entries)
    hash.update(JSON.stringify([entry, workingFile(join(top, entry.slice(3)))]));
  // Git status leaves assume-unchanged and skip-worktree paths out of its dirty entries.
  const tracked = gitBytes(top, ['ls-files', '-v', '-z']).toString('utf8').split('\0');
  for (const entry of tracked)
    if (/^[a-zS] /.test(entry))
      hash.update(JSON.stringify([entry, workingFile(join(top, entry.slice(2)))]));
  return hash.digest('hex');
}

/**
 * Read the commit and the checked-out ref together, including a switch at the same commit. A folder
 * that is not a Git checkout (or a read Git cannot answer) pins nothing: the run goes on.
 */
export function pinSnapshotCheckout(root: string) {
  const readHead = () => {
    try {
      return git(root, ['rev-parse', 'HEAD', '--symbolic-full-name', 'HEAD']);
    } catch {
      return undefined;
    }
  };
  const start = readHead();
  const [head = ''] = start?.split(/\r?\n/, 1) ?? [];
  const changed = (current = head) =>
    new SnapshotCheckoutChanged(shortCommit(root, head), shortCommit(root, current));
  const checkHead = (required: boolean) => {
    if (start === undefined) return;
    const now = readHead();
    if (now === start || (!required && now === undefined)) return;
    throw changed(now?.split(/\r?\n/, 1)[0]);
  };
  return {
    head,
    check: () => checkHead(false),
    progress: (): SnapshotProgressSource | undefined => {
      let slot: { prefix: string; dir: string };
      try {
        const prefix = git(root, ['rev-parse', '--show-prefix']);
        slot = { prefix, dir: snapshotProgressDirectory(root, prefix) };
      } catch {
        return undefined;
      }
      const { prefix, dir } = slot;
      if (start === undefined) return { dir };
      try {
        const top = git(root, ['rev-parse', '--show-toplevel']);
        const output = `${prefix}prototype/snapshots/`;
        const treeHash = () =>
          `${sourceHash(top, output)}:${workingFile(join(root, 'prototype', 'scenes.ts'))}`;
        const tree = treeHash();
        const check = () => {
          checkHead(true);
          try {
            if (treeHash() === tree) return;
          } catch {
            // A resumed run requires a source we can still read.
          }
          throw changed();
        };
        return {
          dir,
          identity: [start, tree],
          check,
          same: () => {
            try {
              check();
              return true;
            } catch {
              return false;
            }
          },
        };
      } catch {
        return { dir };
      }
    },
  };
}
