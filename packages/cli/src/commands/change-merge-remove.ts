import type { SafeDiagnostics } from '@buffcore/contracts/workbench';
import { t } from './change-merge.en.ts';
import {
  context,
  defaultMergeTools,
  dirty,
  locked,
  type MergeGit,
  type Reason,
  refuse,
} from './change-merge.ts';
import { mainCommit } from './main-ref.ts';
import { removeLinks, removePackages } from './remove-links.ts';

export type RemovalResult =
  | { ok: true }
  | ({ ok: false; reason: Reason | 'unmerged' } & (
      | { detail: string; diagnostics?: never }
      | { diagnostics: SafeDiagnostics; detail?: never }
    ));

/**
 * Remove one linked checkout and keep its branch: only when it is clean and its HEAD is reachable
 * from main. Throws when Git or the disk fails; the caller keeps the worktree.
 */
export async function removeCheckout(
  root: string,
  path: string,
  tools: { git: MergeGit } = defaultMergeTools,
): Promise<RemovalResult> {
  if (await dirty(path, tools.git)) return refuse('dirty', 'change.merge.dirty');
  const [main, head] = await Promise.all([
    mainCommit(root, tools.git),
    tools.git(path, ['rev-parse', '--verify', 'HEAD^{commit}']),
  ]);
  const merged = await tools.git(root, ['merge-base', '--is-ancestor', head.trim(), main]).then(
    () => true,
    () => false,
  );
  if (!merged) return { ok: false, reason: 'unmerged', detail: t('change.merge.unmerged') };
  // Its packages' links and junctions go first, as themselves: Git's removal never follows one.
  await removeLinks(path);
  // An untracked top `node_modules` (a clean status means ignored) goes through Node, which reaches
  // the long paths Git for Windows cannot delete.
  if (!(await tools.git(path, ['ls-files', '--', 'node_modules'])).trim())
    await removePackages(path);
  await tools.git(root, ['worktree', 'remove', path]);
  return { ok: true };
}

/** A change's worktree, under the merge lock: the same removal. */
export async function removeWorktree(
  root: string,
  change: string,
  tools = defaultMergeTools,
): Promise<RemovalResult> {
  try {
    return await locked(root, change, tools, async () => {
      const { tree } = await context(root, change, tools.git);
      return removeCheckout(root, tree.path, tools);
    });
  } catch {
    return refuse('held', 'change.merge.remove');
  }
}
