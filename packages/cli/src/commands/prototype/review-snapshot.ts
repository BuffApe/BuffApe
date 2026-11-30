import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { z } from 'zod';
import { ApprovalRefusal } from '../approval-rules.ts';
import type { DataModel } from './data-model.ts';
import { t } from './messages.ts';
import { changedArgs, changedOutsideRecords, prefixArgs } from './record-paths.ts';
import { commitArgs, type GitRead, git, type SnapshotReport } from './report.ts';
import { parseReport } from './snapshot-trust.ts';

export const reviewProofSchema = z.object({
  change: z.string().regex(/^C-\d{3,}$/),
  checkout: z.string(),
  commit: z.string().regex(/^[a-f0-9]{40,64}$/),
  fingerprint: z.string(),
});
export type ReviewProof = z.infer<typeof reviewProofSchema>;
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** The working report and the committed report use exactly the same fingerprints. */
export function snapshotContents(reportBytes: Buffer, dataBytes: Buffer) {
  const report = parseReport(reportBytes);
  return {
    report,
    model: JSON.parse(dataBytes.toString('utf8')) as DataModel,
    fingerprints: {
      report: digest(reportBytes),
      data: digest(dataBytes),
      design: report.design ?? '',
    },
  };
}
export const reviewFingerprint = (hashes: ReturnType<typeof snapshotContents>['fingerprints']) =>
  JSON.stringify(hashes);

/**
 * The review gate: a full passing report whose source still describes this checkout. Whether the
 * report is a finished one (every scene with its shots, in its commit's folder) is the next step's
 * (`requireFinishedReport`, in `recordVersion` and the studio's `verifyRecordProof`): a run that
 * ended only reports its count and proof.
 */
export function snapshotSource(root: string, report: SnapshotReport, read?: GitRead): string {
  if (report.scene !== undefined) throw new ApprovalRefusal(t('prototype.partialSnapshot'));
  if (!Array.isArray(report.problems) || report.problems.length)
    throw new ApprovalRefusal(t('prototype.failedSnapshot'));
  return snapshotSourceCommit(root, report.commit, read);
}

/** The answer when the source is an ancestor but a file other than a version's records changed. */
export class StaleInputs extends ApprovalRefusal {}

const NAMED = 3;

/**
 * A passing review's source must be HEAD or an ancestor, and between them only a version's own
 * records may change (`changedOutsideRecords`, the rule Approve uses too). Any other file refuses, named.
 */
export function snapshotSourceCommit(root: string, source: string, read?: GitRead): string {
  let commit: string;
  let others: string[];
  try {
    read?.want?.(root, prefixArgs);
    commit = git(root, commitArgs(source), read);
    read?.want?.(root, changedArgs(commit, 'HEAD'));
    git(root, ['merge-base', '--is-ancestor', commit, 'HEAD'], read);
    others = changedOutsideRecords(root, commit, 'HEAD', read);
  } catch {
    throw new ApprovalRefusal(t('prototype.staleSnapshot'));
  }
  if (others.length)
    throw new StaleInputs(
      t('prototype.staleInputs', {
        files: others.slice(0, NAMED).join(', '),
        more: others.length > NAMED ? 'yes' : 'no',
        count: String(others.length - NAMED),
      }),
    );
  return commit;
}

export function checkReviewProof(
  root: string,
  change: string,
  commit: string,
  hashes: ReturnType<typeof snapshotContents>['fingerprints'],
  proof: ReviewProof,
) {
  if (
    proof.change !== change ||
    proof.checkout !== realpathSync.native(root) ||
    proof.commit !== commit ||
    proof.fingerprint !== reviewFingerprint(hashes)
  )
    throw new ApprovalRefusal(t('prototype.snapshotMismatch'));
}

/** The runner supplies this expectation; a child rechecks it at the actual write. */
export function requireReviewProof(
  root: string,
  change: string,
  commit: string,
  hashes: ReturnType<typeof snapshotContents>['fingerprints'],
) {
  const expected = process.env.APE_PROTOTYPE_REVIEW_PROOF;
  if (expected === undefined) return;
  try {
    checkReviewProof(root, change, commit, hashes, reviewProofSchema.parse(JSON.parse(expected)));
  } catch {
    throw new ApprovalRefusal(t('prototype.snapshotMismatch'));
  }
}
