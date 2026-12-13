import { realpath } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type { SafeDiagnostics } from '@buffcore/contracts/workbench';
import { changeMerged } from '../usage-events.ts';
import { ApprovalRefusal, approvalRule } from './approval-rules.ts';
import { readChanges } from './change-file.ts';
import { t } from './change-merge.en.ts';
import { checkMergeSource } from './change-merge-after.ts';
import { dirty } from './change-merge-clean.ts';
import { type FinalMerge, measuredTools } from './change-merge-delegate.ts';
import type { MergeFailure } from './change-merge-failure.ts';
import { mainDirtyRefusal } from './change-merge-main.ts';
import { protectedRefusal } from './change-merge-protected.ts';
import { locked } from './change-merge-serial.ts';
import { mergeTemporary } from './change-merge-temporary.ts';
import { migrationClash } from './change-migrations.ts';
import { GitBusy } from './git-safety.ts';
import { MAIN_REF, mainCommit } from './main-ref.ts';
import { mergeCheck } from './merge-check.ts';
import { type MergeAuthority, mergeApprovalAt } from './prototype/merge-approval.ts';
import { hostGit } from './safe-git.ts';
import { checkNotice } from './ui/command-environment.en.ts';
import { deferredSnapshots } from './ui/deferred-checks.ts';
import { type HostLevel, levelElsewhere } from './ui/host.ts';
import type { MergeFacts } from './ui/merge-authority.ts';
import { requiresSnapshot } from './ui/snapshot-evidence.ts';

export type Reason = 'dirty' | 'busy' | 'conflict' | 'checks' | 'held';
export type MergeResult =
  | {
      ok: true;
      commit: string;
      snapshotRequired?: true;
      message?: string;
      detail?: string;
      head?: string;
      receipt?: string;
      revert?: string;
      /** A host merge whose shape has no command known to undo it exactly. */
      revertUnknown?: true;
    }
  | ({
      ok: false;
      status?: 'pending';
      code?: string;
      head?: string;
      receipt?: string;
      reason: Reason;
      commit?: string;
      message?: string;
      /** Why the checks refused the merge, when they did; its `tail` and `tasks` come from output. */
      failure?: MergeFailure;
    } & (
      | { detail: string; diagnostics?: never }
      | { diagnostics: SafeDiagnostics; detail?: never }
    ));
export type MergeGit = (
  cwd: string,
  args: string[],
  maxBuffer?: number,
  input?: string,
) => Promise<string>;
export interface MergeTools {
  git: MergeGit;
  check: typeof mergeCheck;
  approval?: MergeAuthority;
  delegate?: FinalMerge;
  beforeLock?: (head: string) => boolean;
  beforeDelegate?: (cwd: string, refs: string[]) => Promise<void>;
  expectedHead?: string;
  onDirtyMain?: (path: string, offset: string, head: string, paths: string[]) => void;
  localAutomatic?: {
    subject(change: string, title?: string): string;
    beforePublish(cwd: string, refs: string[]): Promise<void>;
    publish(
      head: string,
      action: () => Promise<MergeResult | undefined>,
    ): Promise<MergeResult | undefined>;
  };
  level?: HostLevel;
  /** A person's approval of exactly these held paths and floors; no door passes one yet. */
  approved?: (held: readonly string[]) => Promise<boolean>;
  /** The merge's stop: it ends the merged commit's install. */
  signal?: AbortSignal;
}
export const defaultMergeTools: MergeTools = {
  // No checkout's hooks or settings run in a merge, a catch-up or their reads (safe-git.ts).
  git: async (cwd, args, maxBuffer, input) =>
    (await hostGit(cwd, args, { maxBuffer, input })).trim(),
  check: mergeCheck,
};
export const refuse = (
  reason: Reason,
  key: Parameters<typeof t>[0],
): MergeResult & { ok: false; detail: string; diagnostics?: never } => ({
  ok: false,
  reason,
  detail: t(key),
});
export async function checkouts(root: string, git: MergeGit) {
  return (await git(root, ['worktree', 'list', '--porcelain', '-z']))
    .split('\0\0')
    .flatMap((record) => {
      const fields = record.split('\0');
      const path = fields.find((line) => line.startsWith('worktree '))?.slice(9);
      const branch = fields.find((line) => line.startsWith('branch refs/heads/'))?.slice(18);
      return path && branch ? [{ path, branch }] : [];
    });
}
export async function context(root: string, change: string, git: MergeGit) {
  const trees = await checkouts(root, git);
  const candidates = trees.filter((tree) =>
    new RegExp(`^change/${change}-[a-z0-9][a-z0-9-]*$`).test(tree.branch),
  );
  if (candidates.length !== 1) throw new Error(t('change.merge.missing'));
  const tree = candidates[0];
  if (!tree) throw new Error(t('change.merge.missing'));
  const repo = await git(root, ['rev-parse', '--show-toplevel']);
  return {
    tree,
    main: trees.find((tree) => `refs/heads/${tree.branch}` === MAIN_REF),
    offset: relative(repo, await realpath(root)),
  };
}
async function mergeRefs(root: string, change: string, git: MergeGit) {
  const worktrees = await context(root, change, git);
  const [old, tip] = await Promise.all([
    mainCommit(root, git),
    git(root, ['rev-parse', `refs/heads/${worktrees.tree.branch}`]),
  ]);
  return { ...worktrees, old, tip };
}

export type MergeRefs = Awaited<ReturnType<typeof mergeRefs>>;

/** Check a Studio merge before it can withdraw an existing automatic merge request. */
export async function mergeMigrationClash(root: string, change: string) {
  const refs = await mergeRefs(root, change, defaultMergeTools.git).catch(() => undefined);
  if (refs) return migrationClash(root, refs.old, refs.tip);
}

/** Refuse before taking the lock or asking Git to build a tree. Under the lock, require the same refs. */
export async function withMigrationCheck(
  root: string,
  change: string,
  tools: MergeTools,
  action: (refs: MergeRefs) => Promise<MergeResult>,
): Promise<MergeResult> {
  if (!/^C-\d{3,}$/.test(change)) return refuse('held', 'change.merge.missing');
  const { git } = tools;
  const before = await mergeRefs(root, change, git);
  const detail = await migrationClash(root, before.old, before.tip);
  if (detail) return { ok: false, reason: 'conflict', detail };
  if (tools.beforeLock?.(before.tip) === false) return refuse('busy', 'change.merge.busy');
  return locked(root, change, tools, async () => {
    const current = await mergeRefs(root, change, git);
    if (current.old !== before.old) return refuse('busy', 'change.merge.moved');
    if (current.tip !== before.tip) return refuse('busy', 'change.merge.sourceMoved');
    return action(current);
  });
}

export { dirty } from './change-merge-clean.ts';
export const hasMerge = async (path: string, git: MergeGit) =>
  git(path, ['rev-parse', '--verify', 'MERGE_HEAD']).then(
    () => true,
    () => false,
  );

/**
 * Compare plan/agents.md's entry (mode, type and blob id; empty when absent) at the product root
 * in main and the merge: its tree before checks run, its final commit before promotion (a hook
 * may rewrite it). Any read failure holds it.
 */
export async function hostLevelRefusal(root: string, refs: string[], tools: MergeTools) {
  if (!tools.level) return;
  const entries = await Promise.all(
    refs.map((ref) => tools.git(root, ['ls-tree', ref, '--', './plan/agents.md'])),
  ).catch(() => null);
  if (entries && entries[0] === entries[1]) return;
  const refusal = levelElsewhere(tools.level);
  return { ...refusal, reason: 'held' as const, detail: refusal.error };
}
async function snapshotChecks(root: string, change: string) {
  const plan = await readChanges(root);
  const entry = plan.changes.find((entry) => entry.id === change);
  const commands = deferredSnapshots(entry?.doneWhen ?? []);
  const message = checkNotice(commands.length > 0);
  return { commands, message, title: entry?.title };
}
async function reviewProposedTree(
  root: string,
  offset: string,
  old: string,
  tip: string,
  tools: MergeTools,
) {
  const { git } = tools;
  let proposed: string;
  try {
    proposed = await git(root, ['merge-tree', '--write-tree', old, tip]);
  } catch (error) {
    return (error as { code?: number }).code === 1
      ? refuse('conflict', 'change.merge.conflict')
      : refuse('held', 'change.merge.held');
  }
  // Main's own list decides before the branch's checks, for the branch and the proposed tree.
  const base = await git(root, ['merge-base', old, tip]);
  return (
    (await hostLevelRefusal(root, [old, proposed], tools)) ??
    (await protectedRefusal(root, offset, old, tools, [base, tip], [old, proposed]))
  );
}

async function mergeChecked(
  root: string,
  change: string,
  tools: MergeTools,
  { tree, main, offset, old, tip }: MergeRefs,
): Promise<MergeResult> {
  const measurements: MergeFacts['checks'][number][] = [];
  if (tools.delegate) tools = measuredTools(tools, measurements);
  const { git } = tools;
  const rule = tools.approval ? undefined : approvalRule(root, 'merge', old);
  if (tools.expectedHead && tools.expectedHead !== tip)
    return refuse('busy', 'change.merge.sourceMoved');
  // A studio coding worktree (under any `.ape/worktrees`, by its real path) is written by agents:
  // only main's record can approve its merge. An unreadable path throws, so the merge is held.
  const studio = /[\\/]\.ape[\\/]worktrees[\\/]/i.test(await realpath(tree.path));
  const approval = studio ? old : tip;
  if (
    !(await mergeApprovalAt(rule, join(tree.path, offset), change, tools.approval, {
      git,
      ref: approval,
    }))
  )
    return refuse('held', 'change.merge.approval');
  if (await dirty(tree.path, git, offset)) return refuse('dirty', 'change.merge.dirty');
  const dirtyMain = await mainDirtyRefusal(main?.path, offset, tip, tools);
  if (dirtyMain) return dirtyMain;
  if (main && (await hasMerge(main.path, git))) return refuse('busy', 'change.merge.busy');
  const refusal = await reviewProposedTree(root, offset, old, tip, tools);
  if (refusal) return refusal;
  const { commands, message, title } = await snapshotChecks(join(tree.path, offset), change);
  const sourceFailure = await checkMergeSource(tree.path, change, offset, tip, tools);
  if (sourceFailure) return { ...sourceFailure, message };
  const result = await mergeTemporary(
    root,
    change,
    {
      old,
      tip,
      branch: `refs/heads/${tree.branch}`,
      main: main?.path,
      offset,
      rule,
      approval,
      studio,
    },
    tools,
    measurements,
    tools.localAutomatic?.subject(change, title),
  );
  const snapshot =
    result.ok &&
    (commands.length > 0 || requiresSnapshot(join(main?.path ?? tree.path, offset), result.commit));
  return snapshot ? { ...result, message, snapshotRequired: true } : { ...result, message };
}
/** Person-only action shared by CLI and studio. Nothing pushes or forces a branch. */
export async function mergeOne(
  root: string,
  change: string,
  tools = defaultMergeTools,
  approval?: MergeAuthority,
  level?: HostLevel,
): Promise<MergeResult> {
  if (approval) tools = { ...tools, approval };
  if (level) tools = { ...tools, level };
  try {
    const result = await withMigrationCheck(root, change, tools, (refs) =>
      mergeChecked(root, change, tools, refs),
    );
    void changeMerged(root, result).catch(() => undefined);
    return result;
  } catch (error) {
    if (error instanceof ApprovalRefusal)
      return { ok: false, reason: 'held', detail: error.message };
    if (error instanceof GitBusy) return refuse('held', 'change.merge.gitBusy');
    return refuse('held', 'change.merge.held');
  }
}
export { addChangeMergeCommand } from './change-merge-command.ts';
export { removeWorktree } from './change-merge-remove.ts';
export { locked, lockPath, mergingChange } from './change-merge-serial.ts';
