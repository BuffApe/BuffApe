import type { SafeDiagnostics } from '@buffcore/contracts/workbench';
import { t } from './change-merge.en.ts';
import { context, defaultMergeTools, dirty, locked, type Reason, refuse } from './change-merge.ts';
import { mainCommit } from './main-ref.ts';
import { removeLinks } from './remove-links.ts';

export type RemovalResult =
  | { ok: true }
  | ({ ok: false; reason: Reason | 'unmerged' } & (
      | { detail: string; diagnostics?: never }
      | { diagnostics: SafeDiagnostics; detail?: never }
    ));

/** Keep the branch; Git removes only a clean checkout whose tip is reachable from main. */
export async function removeWorktree(
  root: string,
  change: string,
  tools = defaultMergeTools,
): Promise<RemovalResult> {
  try {
    return await locked(root, change, tools, async () => {
      const { tree } = await context(root, change, tools.git);
      if (await dirty(tree.path, tools.git)) return refuse('dirty', 'change.merge.dirty');
      const main = await mainCommit(root, tools.git);
      const merged = await tools
        .git(root, ['merge-base', '--is-ancestor', `refs/heads/${tree.branch}`, main])
        .then(
          () => true,
          () => false,
        );
      if (!merged) return { ok: false, reason: 'unmerged', detail: t('change.merge.unmerged') };
      // Its packages' links and junctions go first, as themselves: Git's removal never follows one.
      await removeLinks(tree.path);
      await tools.git(root, ['worktree', 'remove', tree.path]);
      return { ok: true };
    });
  } catch {
    return refuse('held', 'change.merge.remove');
  }
}
