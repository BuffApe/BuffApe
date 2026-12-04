import { PrototypeProblem } from '@buffcore/contracts/prototype';
import { z } from 'zod';
import { hostGitBytes, localGitEnv } from '../safe-git.ts';
import { commitArgs, type GitRead, type SnapshotReport } from './report.ts';
import { sha256 } from './snapshot-hashes.ts';
import { parseReport, requireFinishedReport } from './snapshot-trust.ts';

const folderName = /^[a-f0-9]{7,64}$/;
const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const reportPath = /^prototype\/snapshots\/([a-f0-9]{7,64})\/report\.json$/;
const bounds = { timeout: 5000, env: localGitEnv };
/** The reader a caller supplies (the studio's poll runs these reads without blocking), else Git at once. */
const bounded: GitRead = (root, args) => hostGitBytes(root, args, bounds);

const hints = z.array(
  z.object({
    scene: z.string(),
    theme: z.string(),
    mode: z.string(),
    locale: z.string(),
    detail: z.string(),
  }),
);
const problems = z.array(PrototypeProblem);

export interface Ancestor {
  ref: string;
  source: string;
  hash: string;
  report: SnapshotReport;
}

/** One report blob from this product's own path. Both the source and the blob's holder are pinned. */
export function readAncestor(
  root: string,
  current: string,
  ref: string,
  folder: string,
  reader: GitRead = bounded,
): Ancestor {
  const read = (cwd: string, args: string[]) => reader(cwd, args).toString('utf8');
  if (!folderName.test(current) || !oid.test(ref) || !folderName.test(folder)) throw new Error();
  const blob = ['cat-file', 'blob', `${ref}:./prototype/snapshots/${folder}/report.json`];
  // Independent of the blob's answer: a replaying reader fetches them with it, in one round.
  reader.want?.(root, commitArgs(folder));
  if (oid.test(current)) reader.want?.(root, ['merge-base', '--is-ancestor', ref, current]);
  const bytes = reader(root, blob);
  const report = parseReport(bytes);
  requireFinishedReport(report, folder);
  if (report.dirty !== false || report.scene !== undefined) throw new Error();
  if (
    !problems.safeParse(report.problems).success ||
    (report.hints !== undefined && !hints.safeParse(report.hints).success)
  )
    throw new Error();
  const target = oid.test(current)
    ? current
    : read(root, ['rev-parse', '--verify', `${current}^{commit}`]).trim();
  const source = read(root, commitArgs(folder)).trim();
  if (!target.startsWith(current) || !source.startsWith(folder) || target === source)
    throw new Error();
  read(root, ['merge-base', '--is-ancestor', source, ref]);
  read(root, ['merge-base', '--is-ancestor', ref, target]);
  return { ref, source, hash: sha256(bytes), report };
}

/** The newest report change reachable from the snapshot source. Unclear or absent means redraw. */
export function findAncestor(
  root: string,
  current: string,
  reader: GitRead = bounded,
): Ancestor | undefined {
  if (!folderName.test(current)) return;
  try {
    const [ref = '', ...names] = reader(root, [
      'log',
      '-1',
      '--format=%H',
      '--name-only',
      '--no-renames',
      // A commit that only removes old reports (`ape prototype prune`) holds no report to reuse.
      '--diff-filter=d',
      '--diff-merges=first-parent',
      '--relative',
      '--no-notes',
      '--no-show-signature',
      '-z',
      current,
      '--',
      ':(glob)prototype/snapshots/*/report.json',
    ])
      .toString('utf8')
      .split('\0')
      .map((value) => value.trim())
      .filter(Boolean);
    if (names.length !== 1) return;
    const folder = reportPath.exec(names[0] as string)?.[1];
    if (folder) return readAncestor(root, current, ref, folder, reader);
  } catch {
    // No usable committed report, including shallow history and bounded Git reads.
  }
}
