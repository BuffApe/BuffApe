// What Record writes into a version record, and the only uncommitted files it may stand over.
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  approvalHolds,
  type PrototypeVersion,
  type PrototypeVersions,
  prototypeVersionsSchema,
} from '@buffcore/contracts/approvals';
import { ApprovalRefusal } from '../approval-rules.ts';
import { dirtyPaths, leftovers } from '../change-merge-clean.ts';
import { t } from './messages.ts';
import { requireLegacyChange } from './milestone-key.ts';
import { git, gitBytes } from './report.ts';
import { snapshotSource } from './review-snapshot.ts';
import { versionSnapshot } from './version-snapshot.ts';

/** The line Record accepts as a version's why; it writes it trimmed. */
export const isWhy = (why: string) => Boolean(why.trim()) && !/[\r\n]/.test(why);

export const recordText = (record: PrototypeVersions) =>
  `${JSON.stringify(prototypeVersionsSchema.parse(record), null, 2)}\n`;

export function appendVersion(
  record: PrototypeVersions,
  entry: Omit<PrototypeVersion, 'version'>,
): void {
  const version = Math.max(0, ...record.versions.map((kept) => kept.version)) + 1;
  // Whether it ever held (signatures from a clock ahead of this one count): a held one stays.
  if (record.approved && !approvalHolds(record.approved.approval, new Date(8.64e15)))
    delete record.approved;
  // A partial round for an older version lapses; the held approval stays in force.
  delete record.pending;
  record.versions.push({ ...entry, version });
}

/** HEAD's record of a change, or an empty one when HEAD has none. */
function committedRecord(root: string, change: string): PrototypeVersions {
  const path = `prototype/versions/${change}.json`;
  if (!git(root, ['ls-tree', '--name-only', 'HEAD', '--', path])) return { change, versions: [] };
  const bytes = gitBytes(root, ['show', `HEAD:./${path}`]);
  return prototypeVersionsSchema.parse(JSON.parse(bytes.toString('utf8')));
}

/**
 * Whether a change's uncommitted record is one Record could have written now: a change Record
 * accepts, a plain file, and byte for byte HEAD's record plus one Record of the snapshot HEAD
 * holds. Anything else in it, or anything unreadable, is not.
 */
function recordedFromThisSnapshot(root: string, change: string): boolean {
  try {
    requireLegacyChange(root, change);
    const path = join(root, 'prototype', 'versions', `${change}.json`);
    if (!lstatSync(path).isFile()) return false;
    const text = readFileSync(path, 'utf8');
    const added = prototypeVersionsSchema.parse(JSON.parse(text)).versions.at(-1);
    if (!added) return false;
    const { report, fingerprints } = versionSnapshot(root, git(root, ['rev-parse', 'HEAD']));
    const source = snapshotSource(root, report);
    const expected = committedRecord(root, change);
    appendVersion(expected, added);
    return (
      isWhy(added.why) &&
      added.why === added.why.trim() &&
      added.commit === source &&
      added.report === fingerprints.report &&
      added.data === fingerprints.data &&
      added.design === fingerprints.design &&
      recordText(expected) === text
    );
  } catch {
    return false;
  }
}

/** The changes this run records, and every change `plan/changes/` holds. */
export interface Standing {
  recording: readonly string[];
  known: ReadonlySet<string>;
}

/** An unstaged status line for the record of a known change that is not being recorded now. */
function waitingRecord(root: string, prefix: string, line: string, standing: Standing): boolean {
  if (!/^(\?\?| M) /.test(line)) return false;
  const folder = `${prefix}prototype/versions/`;
  const [file = ''] = dirtyPaths(line);
  const name = file.startsWith(folder) ? file.slice(folder.length) : '';
  const change = /^(C-\d{3,})\.json$/.exec(name)?.[1];
  if (!change || standing.recording.includes(change) || !standing.known.has(change)) return false;
  return recordedFromThisSnapshot(root, change);
}

/**
 * Every path counts: the record and change files are read from the checkout itself. Set aside are
 * the snapshot's own untracked folders (`prototype/snapshots/<commit>/`, what a --scene run
 * leaves), exactly as a merge sets them aside: Record reads committed bytes, never them. With
 * `standing`, so is another change's record of this same snapshot (`recordedFromThisSnapshot`).
 */
export function requireCleanCheckout(root: string, standing?: Standing): void {
  const status = gitBytes(root, ['status', '--porcelain=v1', '--untracked-files=all']);
  const prefix = git(root, ['rev-parse', '--show-prefix']);
  const dirty = leftovers(status.toString('utf8'), prefix, () =>
    git(root, ['rev-parse', '--show-toplevel']),
  )
    .split('\n')
    .filter(Boolean)
    .filter((line) => !standing || !waitingRecord(root, prefix, line, standing))
    .map((line) => line.trim().replace(/^\S+\s+/, ''));
  if (dirty.length) throw new ApprovalRefusal(t('prototype.dirty', { files: dirty.join(', ') }));
}
