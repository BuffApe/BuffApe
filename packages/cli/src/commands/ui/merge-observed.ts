import { type ObservedMerge, revertCommand } from '@buffcore/contracts/workbench';
import type { MergeResult } from '../change-merge.ts';
import { mainCommit } from '../main-ref.ts';
import { hostGit } from '../safe-git.ts';
import { type HostMergeAnswer, type MergeFacts, mergeRefusal, mergeT } from './merge-authority.ts';

/** Independent, bounded Git reads. No answer or receipt ever supplies a Git command. */
export const observedGit = async (root: string, args: string[]): Promise<string> =>
  (await hostGit(root, args, { timeout: 2_000, env: { GIT_NO_LAZY_FETCH: '1' } })).trim();

/** Exit 1 is the answer "no"; any other failure (a hung or broken Git) is unknown and throws. */
export const isAncestor = (root: string, ancestor: string, of: string): Promise<boolean> =>
  observedGit(root, ['merge-base', '--is-ancestor', ancestor, of]).then(
    () => true,
    (error: { code?: unknown }) => {
      if (error.code !== 1) throw error;
      return false;
    },
  );
export const mainHas = async (root: string, head: string) =>
  isAncestor(root, head, await mainCommit(root, observedGit));

export type MainMerge = ObservedMerge & { main: string };
/** Main moved past `base` and contains `head`: the commit that brought it in, from Git alone. */
export async function observeMain(
  root: string,
  head: string,
  base: string,
): Promise<MainMerge | undefined> {
  const main = await mainCommit(root, observedGit);
  if (
    main === base ||
    !(await isAncestor(root, base, main)) ||
    !(await isAncestor(root, head, main)) ||
    (await isAncestor(root, head, base))
  )
    return;
  const path = (
    await observedGit(root, ['rev-list', '--first-parent', '--reverse', `${base}..${main}`])
  )
    .split('\n')
    .filter(Boolean);
  for (const commit of path) {
    if (!(await isAncestor(root, head, commit))) continue;
    const parents = (await observedGit(root, ['show', '-s', '--format=%P', commit])).split(' ');
    const commits = Number(await observedGit(root, ['rev-list', '--count', `${base}..${head}`]));
    // Only a fast-forward needs the range's own merges: its revert cannot walk through one.
    const merges =
      commit === head
        ? Number(await observedGit(root, ['rev-list', '--merges', '--count', `${base}..${head}`]))
        : 0;
    return { main, commit, parents: parents.length, commits, merges, second: parents[1] };
  }
}

/** What the host's answer amounts to, once Git agrees: only an observed merge is a success. */
export async function observeMerge(
  root: string,
  facts: Pick<MergeFacts, 'head' | 'base'>,
  answer: HostMergeAnswer,
): Promise<MergeResult> {
  let main: string | undefined;
  try {
    main = await mainCommit(root, observedGit);
    const seen = answer.status === 'merged' && (await observeMain(root, facts.head, facts.base));
    if (answer.status !== 'merged' || !seen) throw new Error();
    const revert = revertCommand(facts.base, facts.head, seen);
    return {
      ok: true,
      commit: seen.main,
      head: answer.head,
      receipt: answer.receipt,
      // No command is invented for a shape that has none: the person is asked.
      ...(revert ? { revert } : { revertUnknown: true as const }),
      detail: mergeT('ui.merge.merged', { head: answer.head, receipt: answer.receipt }),
    };
  } catch {
    const code = answer.status === 'not_merged' ? answer.code : 'merge_not_observed';
    return { ...mergeRefusal(code), ...(main && main !== facts.base ? { commit: main } : {}) };
  }
}
