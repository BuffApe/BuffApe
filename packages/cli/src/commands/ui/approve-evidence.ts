// What Approve asks before it signs a version: does the evidence still hold? The version's snapshot
// (report, data and design hashes the record keeps) must still be what HEAD commits, no snapshot
// file may wait uncommitted, and between the snapshot's source commit and HEAD the whole repository
// may change only in the version's own records: snapshots, version records, the plan's change
// files, the brand approval and the approval rule. Any other changed file (a source, a data file's import, a
// lockfile, a package beside the product) is a difference, because what the snapshot reads is not
// listed here. The answer names each difference.
import { createHash } from 'node:crypto';
import type { PrototypeVersion } from '@buffcore/contracts/approvals';
import { changedOutsideRecords } from '../prototype/record-paths.ts';
import { type GitRead, gitBytes, git as read } from '../prototype/report.ts';
import { parseReport } from '../prototype/snapshot-trust.ts';
import { hostGitBytes } from '../safe-git.ts';

export interface Difference {
  kind: 'report' | 'data' | 'design' | 'uncommitted' | 'inputs';
  /** Relative names of the files concerned (a few; `count` is how many). */
  names: string[];
  count: number;
}

const NAMED = 3;

// The checkout may hold an agent's work: Git runs through the host's safe helper (hooks off).
const run: GitRead = (cwd, args) => hostGitBytes(cwd, args, { timeout: 30_000 });
const git = (root: string, ...args: string[]) => read(root, args, run);
const bytes = (root: string, ...args: string[]) => gitBytes(root, args, run);
const digest = (content: Buffer) => createHash('sha256').update(content).digest('hex');
const some = (list: string[], kind: Difference['kind']): Difference[] =>
  list.length ? [{ kind, names: list.slice(0, NAMED), count: list.length }] : [];

/** The recorded report, data and design against what HEAD commits for them. */
function evidence(root: string, version: PrototypeVersion): Difference[] {
  const files = git(root, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'prototype/snapshots/')
    .split('\n')
    .filter(Boolean);
  const reports = files.filter((file) => file.endsWith('/report.json'));
  for (const file of reports) {
    const report = bytes(root, 'show', `HEAD:./${file}`);
    const data = file.replace(/report\.json$/, 'data.json');
    if (digest(report) !== version.report || !files.includes(data)) continue;
    const found: Difference['kind'][] = [];
    if (digest(bytes(root, 'show', `HEAD:./${data}`)) !== version.data) found.push('data');
    if ((parseReport(report).design ?? '') !== version.design) found.push('design');
    return found.map((kind) => ({ kind, names: [], count: 0 }));
  }
  return [{ kind: 'report', names: [], count: 0 }];
}

/** Changed paths between the snapshot's source commit and HEAD that are not the version's records. */
function inputs(root: string, version: PrototypeVersion): Difference[] {
  return some(changedOutsideRecords(root, version.commit, 'HEAD', run), 'inputs');
}

/** Snapshot files that wait uncommitted: untracked folders and edited files, by their own names. */
function uncommitted(root: string): Difference[] {
  const lines = git(root, 'status', '--porcelain', '--', 'prototype/snapshots/')
    .split('\n')
    .filter(Boolean);
  // The first line lost its leading space to the trim in `git()`: drop the status word, keep the name.
  return some(
    lines.map((line) => line.trim().replace(/^\S+\s+/, '')),
    'uncommitted',
  );
}

/** Every way the version's snapshot no longer holds; empty when it still does. Throws on a git failure. */
export function snapshotDifferences(root: string, version: PrototypeVersion): Difference[] {
  return [...uncommitted(root), ...evidence(root, version), ...inputs(root, version)];
}
