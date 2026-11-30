import type { PlanFacts, StudioState } from '@buffcore/contracts/workbench';
import { fourAtATime } from '../change-screens.ts';
import { mainCommit } from '../main-ref.ts';
import { hostGit, localGitEnv } from '../safe-git.ts';
import { shallowHistory } from './merged-branches.ts';

const git = (root: string, args: string[]) =>
  hostGit(root, args, { env: localGitEnv, timeout: 10_000 });

/** Only an exact recorded commit can be checked. An unreadable commit or main stays unknown. */
export async function versionOnMain(
  root: string,
  commit: string,
  main?: string,
): Promise<boolean | undefined> {
  if (!/^[a-f0-9]{40}$/.test(commit)) return undefined;
  try {
    const tip = main ?? (await mainCommit(root, git));
    await git(root, ['merge-base', '--is-ancestor', commit, tip]);
    return true;
  } catch (error) {
    return (error as { code?: unknown }).code === 1 ? false : undefined;
  }
}

export async function planPrototypeOnMain(
  root: string,
  plan: PlanFacts | undefined,
  versions: StudioState['versions'],
) {
  if (!plan?.changes.length || !versions?.length) return plan;
  const latest = new Map(
    versions.flatMap((record) => {
      const version = record.versions.at(-1);
      return version
        ? [
            [
              record.change,
              { commit: version.commit, approved: record.approved?.version === version.version },
            ] as const,
          ]
        : [];
    }),
  );
  if (!latest.size) return plan;
  // Pending reviews need the recorded version, but only unfinished builds need its ancestry.
  const commits = plan.changes.flatMap(({ id, state }) => {
    const version = latest.get(id);
    return state !== 'merged' && version?.approved ? version.commit : [];
  });
  const main =
    commits.length && (await shallowHistory((args) => git(root, args)).catch(() => true)) === false
      ? await mainCommit(root, git).catch(() => undefined)
      : undefined;
  const ancestry = main
    ? new Map(
        await fourAtATime(
          [...new Set(commits)],
          async (commit) => [commit, await versionOnMain(root, commit, main)] as const,
        ),
      )
    : undefined;
  return {
    ...plan,
    changes: plan.changes.map((change) => {
      const version = latest.get(change.id);
      return version
        ? { ...change, latestPrototypeOnMain: ancestry?.get(version.commit) ?? null }
        : change;
    }),
  };
}
