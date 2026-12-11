import { constants } from 'node:fs';
import { appendFile, lstat, mkdtemp, realpath, rmdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { ApprovalRule } from '@buffcore/contracts/approvals';
import {
  hostLevelRefusal,
  type MergeGit,
  type MergeResult,
  type MergeTools,
  refuse,
} from './change-merge.ts';
import { checkMerged } from './change-merge-after.ts';
import { same } from './change-merge-clean.ts';
import { delegateMerge } from './change-merge-delegate.ts';
import { failedChecks } from './change-merge-failure.ts';
import { mergeLockName } from './change-merge-lock.ts';
import { movedRefs, promotionRefusal, publicationDirtyMain, unmoved } from './change-merge-main.ts';
import { protectedRefusal } from './change-merge-protected.ts';
import { brokenRecords } from './change-merge-records.ts';
import { MAIN_REF } from './main-ref.ts';
import { installMerged } from './merge-install.ts';
import { mergeApprovalAt } from './prototype/merge-approval.ts';
import { emptyCheckout } from './remove-links.ts';
import { heldMainMove } from './ui/chat/acp-hold.ts';
import type { MergeFacts } from './ui/merge-authority.ts';
import { MergePublicationLockError } from './ui/merge-hold.ts';

/**
 * Promote only a checked commit. CAS refuses concurrent ref moves; read-tree preserves new edits.
 * While an ACP turn runs on the repository the move waits for it to end (acp-hold.ts).
 */
async function moveMain(
  root: string,
  refs: MergeRefs,
  commit: string,
  tools: MergeTools,
): Promise<MergeResult> {
  const common = await tools
    .git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
    .then(
      (out) => out.trim() || undefined,
      () => undefined,
    );
  return heldMainMove(common, () => movedMain(root, refs, commit, tools));
}
async function movedMain(
  root: string,
  refs: MergeRefs,
  commit: string,
  { git, localAutomatic, onDirtyMain }: MergeTools,
): Promise<MergeResult> {
  const { main, old, tip, branch } = refs;
  // Main moves only here, from `old`, the commit every check read: anything else that moved it
  // fails the swap, and the refusal says main moved only when a read just now shows it.
  try {
    if (localAutomatic) {
      const refusal = await localAutomatic.publish(tip, async () => {
        const dirtyMain = publicationDirtyMain(root, main, refs.offset, tip, onDirtyMain);
        if (dirtyMain) return (await movedRefs(root, refs, git)) ?? dirtyMain;
        await git(
          root,
          ['update-ref', '--stdin'],
          undefined,
          `verify ${branch} ${tip}\nupdate ${MAIN_REF} ${commit} ${old}\n`,
        );
        return undefined;
      });
      if (refusal) return refusal;
    } else await git(root, ['update-ref', MAIN_REF, commit, old]);
  } catch (error) {
    if (error instanceof MergePublicationLockError)
      return { ok: false, reason: 'held', detail: error.message };
    if (localAutomatic)
      return (await movedRefs(root, refs, git)) ?? refuse('held', 'change.merge.held');
    return unmoved(root, old, git, refuse('busy', 'change.merge.busy'));
  }
  if (main) {
    try {
      await git(main, ['read-tree', '-u', '-m', old, commit]);
    } catch {
      await git(root, ['update-ref', MAIN_REF, old, commit]);
      return refuse('dirty', 'change.merge.dirty');
    }
  }
  return { ok: true, commit, ...(localAutomatic ? { head: tip } : {}) };
}
async function promote(root: string, refs: MergeRefs, commit: string, tools: MergeTools) {
  return (await promotionRefusal(root, refs, tools)) ?? moveMain(root, refs, commit, tools);
}
/**
 * Only this disposable checkout is removed; no product checkout is reset and no hook is bypassed.
 * ape deletes what it holds first, each link and junction as itself, so no deletion follows one out
 * of it; when anything stays, Git never runs. Git then removes the empty checkout and its records.
 * Whether it is gone.
 */
async function discard(root: string, path: string, git: MergeGit): Promise<boolean> {
  try {
    await emptyCheckout(path);
    await git(root, ['worktree', 'remove', '--force', path]);
    return true;
  } catch {
    return false;
  }
}

/** Called under the dead owner's takeover claim, for only the checkout that lock names. */
export async function recoverTemporary(root: string, common: string, name: string, git: MergeGit) {
  if (!/^ape-merge-[A-Za-z0-9]{6}$/.test(name)) return false;
  try {
    const path = join(await realpath(common), name);
    const registered = (await git(root, ['worktree', 'list', '--porcelain', '-z']))
      .split('\0\0')
      .map((record) => record.split('\0'))
      .find(([field]) => field?.startsWith('worktree ') && same(field.slice(9), path));
    if (
      registered &&
      (!registered.includes('detached') || registered.some((field) => /^locked(?: |$)/.test(field)))
    )
      return false;
    const entry = await lstat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (entry && (!entry.isDirectory() || !same(await realpath(path), path))) return false;
    if (registered) {
      if (entry) await emptyCheckout(path);
      await git(root, ['worktree', 'remove', '--force', path]);
    } else if (entry) await rmdir(path);
    return true;
  } catch {
    return false;
  }
}
interface MergeRefs {
  old: string;
  tip: string;
  branch: string;
  main?: string;
  offset: string;
  rule?: ApprovalRule;
  /** The commit whose approval record the gate reads: main's, or the branch's outside the studio. */
  approval: string;
  /** The branch came from a studio coding worktree, which agents write. */
  studio: boolean;
}
async function temporaryCheckout(root: string, old: string, git: MergeGit): Promise<string> {
  const common = await git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const path = await mkdtemp(join(common, 'ape-merge-'));
  try {
    // Record the name before registering a worktree. The merge lock already holds our owner.
    await appendFile(join(common, mergeLockName), `${basename(path)}\n`, {
      flag: constants.O_WRONLY | constants.O_APPEND,
    });
    await git(root, ['worktree', 'add', '--detach', path, old]);
  } catch (error) {
    await rmdir(path);
    throw error;
  }
  return path;
}
/** What the temporary checkout settled: a result (`promoted`: main may have moved), or a commit to promote. */
type Settled = { result: MergeResult; promoted?: true } | { commit: string };

/** Install what the merged commit adds (only when its lockfile changed), then run its checks. */
async function installedAndChecked(
  root: string,
  change: string,
  path: string,
  refs: MergeRefs,
  tools: MergeTools,
  commit: string,
): Promise<MergeResult | undefined> {
  const { git } = tools;
  const installed = await installMerged(
    join(path, refs.offset),
    refs.main && join(refs.main, refs.offset),
    { git, before: refs.old, root, signal: tools.signal },
  );
  const refused = installed.ok
    ? await checkMerged(path, change, refs.offset, commit, tools)
    : failedChecks('after', installed.failure);
  if (refused) return unmoved(root, refs.old, git, refused);
}

async function settle(
  root: string,
  change: string,
  path: string,
  refs: MergeRefs,
  tools: MergeTools,
  checks: MergeFacts['checks'][number][],
  subject?: string,
): Promise<Settled> {
  const { git } = tools;
  try {
    await git(path, [
      'merge',
      '--no-ff',
      ...(subject ? ['--no-log', '-m', subject] : ['--no-edit']),
      refs.tip,
    ]);
  } catch {
    return { result: refuse('held', 'change.merge.held') };
  }
  const commit = await git(path, ['rev-parse', 'HEAD']);
  if (tools.localAutomatic && commit === refs.old)
    return { result: refuse('held', 'change.merge.already') };
  if (await brokenRecords(git, join(path, refs.offset), refs.old, change, refs.studio))
    return { result: refuse('held', 'change.merge.records') };
  const refused = await installedAndChecked(root, change, path, refs, tools, commit);
  if (refused) return { result: refused };
  // What main would take, with any commit a hook made on top, is held by main's list too.
  const refusal =
    (await hostLevelRefusal(root, [refs.old, commit], tools)) ??
    (await protectedRefusal(root, refs.offset, refs.old, tools, [refs.old, commit]));
  if (refusal) return { result: await unmoved(root, refs.old, git, refusal) };
  if (
    !(await mergeApprovalAt(refs.rule, join(path, refs.offset), change, tools.approval, {
      git,
      ref: refs.approval,
    }))
  )
    return { result: refuse('held', 'change.merge.approval') };
  if (tools.delegate)
    return {
      result: await delegateMerge(root, change, path, refs, commit, tools, checks),
      promoted: true,
    };
  if (tools.approval && !tools.localAutomatic)
    return {
      result: await promote(root, refs, commit, tools),
      promoted: true,
    };
  return { commit };
}

/** Read the checked HEAD again before Git removes the temporary worktree and its refs. */
async function checkedCheckout(
  root: string,
  path: string,
  refs: MergeRefs,
  commit: string,
  git: MergeGit,
) {
  const tip = await git(root, ['rev-parse', refs.branch]).catch(() => undefined);
  if (!tip) return refuse('held', 'change.merge.held');
  if (tip !== refs.tip) return refuse('busy', 'change.merge.sourceMoved');
  const head = await git(path, ['rev-parse', 'HEAD']).catch(() => undefined);
  if (!head) return refuse('busy', 'change.merge.candidateUnreadable');
  if (head !== commit) return refuse('busy', 'change.merge.candidateMoved');
}

/**
 * A checkout that could not be removed refuses in a fixed sentence (never a bare "held"), unless
 * main may already hold the merge: a delegated merge, or a promotion that moved main.
 */
export async function mergeTemporary(
  root: string,
  change: string,
  refs: MergeRefs,
  tools: MergeTools,
  checks: MergeFacts['checks'][number][],
  subject?: string,
): Promise<MergeResult> {
  const { git } = tools;
  const path = await temporaryCheckout(root, refs.old, git);
  let settled: Settled;
  try {
    settled = await settle(root, change, path, refs, tools, checks, subject);
    if ('commit' in settled && tools.localAutomatic) {
      let refusal = await promotionRefusal(root, refs, tools);
      if (!refusal) {
        await tools.localAutomatic.beforePublish(root, [refs.old, settled.commit]);
        refusal = await checkedCheckout(root, path, refs, settled.commit, git);
      }
      if (refusal) settled = { result: refusal };
    }
  } catch (error) {
    if (await discard(root, path, git)) throw error;
    return refuse('held', 'change.merge.leftover');
  }
  const gone = await discard(root, path, git);
  if ('commit' in settled) {
    if (!gone) return refuse('held', 'change.merge.leftover');
    return tools.localAutomatic
      ? moveMain(root, refs, settled.commit, tools)
      : promote(root, refs, settled.commit, tools);
  }
  const { result, promoted } = settled;
  if (gone || (promoted && (tools.delegate || result.ok || result.commit))) return result;
  return refuse('held', 'change.merge.leftover');
}
