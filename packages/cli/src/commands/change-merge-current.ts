import { statSync } from 'node:fs';
import { leftovers } from './change-merge-clean.ts';
import { mainCommitSync } from './main-ref.ts';
import type { MergeAuthority } from './prototype/merge-approval.ts';
import { hostGitSync } from './safe-git.ts';

type Git = (cwd: string, args: string[]) => string;
/** One delegated merge's reads: a checkout whose status text is unchanged keeps what it set aside. */
export type CurrentMemo = Map<string, { status: string; left: string }>;

/**
 * What the checkout's status lists once the studio's own old snapshot folders are set aside (as the
 * merge's own clean check does); the disposable candidate checkout (no `offset`) stays strict.
 */
function unclean(git: Git, path: string, offset: string | undefined, memo: CurrentMemo): string {
  const status = git(path, ['status', '--porcelain=v1', '--untracked-files=all']);
  if (offset === undefined) return status;
  const seen = memo.get(path);
  if (seen?.status === status) return seen.left;
  const left = leftovers(status, offset, () => git(path, ['rev-parse', '--show-toplevel']));
  memo.set(path, { status, left });
  return left;
}

/** Synchronous final use after the last await; slow or unreadable Git withdraws delegation. */
export function currentMerge(
  root: string,
  source: { path: string; branch: string },
  candidatePath: string,
  refs: { old: string; tip: string; main?: string },
  candidate: string,
  approval?: MergeAuthority,
  memo: CurrentMemo = new Map(),
): boolean {
  // As the merge's own Git reads (4 MB); more output fails, and delegation is withdrawn.
  const git: Git = (cwd, args) =>
    hostGitSync(cwd, args, { timeout: 2_000, env: { GIT_NO_LAZY_FETCH: '1' } }).trim();
  try {
    const main = git(root, ['worktree', 'list', '--porcelain', '-z'])
      .split('\0\0')
      .find((record) => record.split('\0').includes('branch refs/heads/main'));
    if (
      main
        ?.split('\0')
        .find((field) => field.startsWith('worktree '))
        ?.slice(9) !== refs.main ||
      git(source.path, ['symbolic-ref', 'HEAD']) !== `refs/heads/${source.branch}`
    )
      return false;
    if (
      mainCommitSync((args) => git(root, args)) !== refs.old ||
      git(root, ['rev-parse', `refs/heads/${source.branch}`]) !== refs.tip ||
      git(source.path, ['rev-parse', 'HEAD']) !== refs.tip ||
      git(candidatePath, ['rev-parse', 'HEAD']) !== candidate
    )
      return false;
    const offset = git(root, ['rev-parse', '--show-prefix']);
    for (const path of [source.path, candidatePath, ...(refs.main ? [refs.main] : [])]) {
      if (unclean(git, path, path === candidatePath ? undefined : offset, memo)) return false;
      const merge = git(path, ['rev-parse', '--path-format=absolute', '--git-path', 'MERGE_HEAD']);
      if (statSync(merge, { throwIfNoEntry: false })) return false;
    }
    return !approval || approval.current();
  } catch {
    return false;
  }
}
