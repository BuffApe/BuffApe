import {
  type ApprovalRule,
  approvalHolds,
  prototypeVersionsSchema,
} from '@buffcore/contracts/approvals';
import { requireLegacyChange, requireLegacyChangeAt } from './milestone-key.ts';
import { approvedIn } from './versions.ts';

/** Internal, request-owned gate. current() is synchronous at the final ref move. */
export interface MergeAuthority {
  code?: string;
  check(root: string, change: string): Promise<boolean>;
  current(): boolean;
  refresh(): Promise<boolean>;
}
/**
 * Where a local merge reads the approval for a studio coding checkout: main's committed record.
 * A person's own checkout is read at its branch tip.
 */
export interface MainRecord {
  git: (cwd: string, args: string[], maxBuffer?: number) => Promise<string>;
  /** Main's commit (a 40-hex id), so the record read cannot move under the merge. */
  ref: string;
}
export const mergeApprovalAt = (
  rule: ApprovalRule | undefined,
  root: string,
  change: string,
  authority: MergeAuthority | undefined,
  main: MainRecord,
) => {
  requireLegacyChange(root, change);
  return authority ? authority.check(root, change) : mergeApprovalHolds(rule, root, change, main);
};

/**
 * Merging is a person's act, using the change's prototype signatures, not a seventh kind. A coding
 * turn can write and commit its own worktree's record, so for a studio coding checkout only main's
 * record counts (a person's own checkout is read at its branch tip).
 */
export async function mergeApprovalHolds(
  rule: ApprovalRule | undefined,
  root: string,
  change: string,
  main: MainRecord,
): Promise<boolean> {
  requireLegacyChange(root, change);
  await requireLegacyChangeAt(root, change, main.ref, main.git);
  if (!rule) return true;
  const now = new Date();
  try {
    const record = prototypeVersionsSchema.parse(
      JSON.parse(await main.git(root, ['show', `${main.ref}:./prototype/versions/${change}.json`])),
    );
    if (record.change !== change) return false;
    approvedIn(record, change, now);
    return !!record.approved && approvalHolds({ ...record.approved.approval, rule }, now);
  } catch {
    return false;
  }
}
