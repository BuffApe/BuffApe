import {
  checkouts,
  hasMerge,
  type MergeGit,
  type MergeResult,
  type MergeTools,
  refuse,
} from './change-merge.ts';
import { dirtyPaths, dirtyStatus, leftovers, statusArgs } from './change-merge-clean.ts';
import { MAIN_REF, mainCheckoutIn, mainCommit } from './main-ref.ts';
import { hostGitSync, localGitEnv } from './safe-git.ts';

/** Let Autopilot distinguish main's existing refusal without changing a person's result. */
export async function mainDirtyRefusal(
  path: string | undefined,
  offset: string,
  head: string,
  { git, onDirtyMain }: MergeTools,
) {
  if (!path) return;
  const status = await dirtyStatus(path, git, offset);
  return dirtyRefusal(status, path, offset, head, onDirtyMain);
}

/** Main can acquire edits during temporary checkout cleanup. Read again inside the CAS guard. */
export function publicationDirtyMain(
  root: string,
  path: string | undefined,
  offset: string,
  head: string,
  onDirtyMain: MergeTools['onDirtyMain'],
) {
  const option = { timeout: 2_000, env: localGitEnv };
  const registered = mainCheckoutIn(
    hostGitSync(root, ['worktree', 'list', '--porcelain', '-z'], option),
  );
  if (registered !== path) return refuse('busy', 'change.merge.busy');
  if (!path) return;
  const status = hostGitSync(path, statusArgs, option);
  return dirtyRefusal(
    leftovers(status, offset, () => path),
    path,
    offset,
    head,
    onDirtyMain,
  );
}

function dirtyRefusal(
  status: string,
  path: string,
  offset: string,
  head: string,
  report: MergeTools['onDirtyMain'],
) {
  if (!status) return;
  report?.(path, offset, head, dirtyPaths(status));
  return refuse('dirty', 'change.merge.dirty');
}

/** A refusal says main has not moved only while it is still `old`: the branch's checks ran. */
export async function unmoved(root: string, old: string, git: MergeGit, refusal: MergeResult) {
  const now = await mainCommit(root, git).catch(() => '');
  return now === old ? refusal : refuse('busy', 'change.merge.moved');
}

export async function promotionRefusal(
  root: string,
  { main, old, offset, tip }: { main?: string; old: string; offset: string; tip: string },
  tools: MergeTools,
) {
  const { git, approval } = tools;
  // A moved main may look busy or dirty; say it moved when the ref confirms it.
  const registered = (await checkouts(root, git)).find(
    (tree) => `refs/heads/${tree.branch}` === MAIN_REF,
  );
  if (registered?.path !== main || (main && (await hasMerge(main, git))))
    return unmoved(root, old, git, refuse('busy', 'change.merge.busy'));
  const dirtyMain = await mainDirtyRefusal(main, offset, tip, tools);
  if (dirtyMain) return unmoved(root, old, git, dirtyMain);
  if (approval && (!(await approval.refresh()) || !approval.current()))
    return refuse('held', 'change.merge.approval');
}

export async function movedRefs(
  root: string,
  { branch, old, tip }: { branch: string; old: string; tip: string },
  git: MergeGit,
) {
  const currentTip = await git(root, ['rev-parse', branch]).catch(() => undefined);
  if (currentTip && currentTip !== tip) return refuse('busy', 'change.merge.sourceMoved');
  const currentMain = await mainCommit(root, git).catch(() => undefined);
  if (currentMain && currentMain !== old) return refuse('busy', 'change.merge.moved');
}
