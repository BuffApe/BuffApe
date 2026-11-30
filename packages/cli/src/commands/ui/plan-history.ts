import type { Change } from '../change-file.ts';
import { mainCommit } from '../main-ref.ts';
import { changeTrailerLine, changeTrailers } from '../parse-change-trailers.ts';
import { HOST_GIT_MAX_BUFFER, hostGit, localGitEnv } from '../safe-git.ts';
import { shallowHistory } from './merged-branches.ts';

const historyBounds = { maxBuffer: HOST_GIT_MAX_BUFFER, timeout: 10_000, env: localGitEnv };
const git = (root: string, args: string[]) => hostGit(root, args, historyBounds);

/** Only the plan's own branch names and the completion evidence reachable from local main. */
export async function planHistory(root: string, changes: readonly Change[], strict = false) {
  const [refs, main, shallow] = await Promise.all([
    git(root, ['for-each-ref', '--format=%(refname:lstrip=2) %(objectname)', 'refs/heads/']).catch(
      () => undefined,
    ),
    mainCommit(root, git).catch(() => undefined),
    shallowHistory((args) => git(root, args)).catch(() => undefined),
  ]);
  const branches = new Map<string, string>();
  for (const line of (refs ?? '').trim().split(/\r?\n/)) {
    const [branch, tip] = line.split(' ');
    if (branch && tip) branches.set(branch, tip);
  }
  // A failed or oversized read supplies no completion evidence, including for branch tips.
  const completion =
    main && (!strict || (refs !== undefined && shallow === false))
      ? await completedChanges(root, main, changes, branches, shallow ?? true).catch(
          () => undefined,
        )
      : undefined;
  return {
    main,
    branches,
    shallow,
    done: completion?.done,
    onMain: refs === undefined ? undefined : completion?.onMain,
  };
}

async function completedChanges(
  root: string,
  main: string,
  changes: readonly Change[],
  branches: ReadonlyMap<string, string>,
  shallow: boolean,
) {
  const inferBranchMerges = !shallow && changes.some(({ branch }) => branches.has(branch));
  const trailers = await readTrailers(root, main);
  const needsAncestry = inferBranchMerges || changes.some(({ doneIn }) => doneIn);
  const ancestry = needsAncestry
    ? await readAncestry(root, main)
    : !shallow && changes.some(({ id }) => trailers.has(id))
      ? await readAncestry(root, main).catch(() => new Map<string, string[]>())
      : new Map<string, string[]>();
  const firstParents = new Set<string>();
  let hasMerge = false;
  for (let oid = knownCommit(ancestry, main); oid && !firstParents.has(oid); ) {
    const parents = ancestry.get(oid) ?? [];
    firstParents.add(oid);
    hasMerge ||= parents.length > 1;
    oid = parents[0];
  }
  const done = new Set<Change>();
  const onMain = new Set<Change>();
  for (const change of changes) {
    const { id, branch, doneIn } = change;
    const tip = inferBranchMerges ? knownCommit(ancestry, branches.get(branch)) : undefined;
    const merged = tip && !firstParents.has(tip);
    const commits = [...(trailers.get(id) ?? [])];
    const recorded = doneIn && knownCommit(ancestry, doneIn.toLowerCase());
    if (recorded) commits.push(recorded);
    if (merged || commits.length) done.add(change);
    // A deleted branch can no longer be matched to an unnamed merge.
    if (shallow || merged || (hasMerge && !branches.has(branch))) continue;
    if (
      commits.length &&
      commits.every((oid) => firstParents.has(oid) && (ancestry.get(oid)?.length ?? 0) < 2)
    )
      onMain.add(change);
  }
  return { done, onMain };
}

async function readTrailers(root: string, main: string) {
  const history = await hostGit(
    root,
    [
      'log',
      '--no-notes',
      '--no-show-signature',
      '--no-decorate',
      '--no-color',
      '--no-patch',
      '-z',
      '--abbrev=7',
      '--extended-regexp',
      `--grep=${changeTrailerLine.source}`,
      '--format=%h%n%(trailers)',
      main,
      '--',
    ],
    historyBounds,
  );
  // Git's value-only and key filters normalize spacing. Check the block as written.
  const byChange = new Map<string, string[]>();
  for (const block of history.split('\0')) {
    const end = block.indexOf('\n');
    for (const id of changeTrailers(block.slice(end + 1))) {
      const commits = byChange.get(id) ?? [];
      commits.push(block.slice(0, end));
      byChange.set(id, commits);
    }
  }
  return byChange;
}

/** One ancestry batch for doneIn, trailer commits and surviving branch tips. */
async function readAncestry(root: string, main: string) {
  const ancestry = await hostGit(
    root,
    ['rev-list', '--no-commit-header', '--abbrev=7', '--format=%h %p', main],
    historyBounds,
  );
  const commits = new Map<string, string[]>();
  for (const row of ancestry.trimEnd().split(/\r?\n/)) {
    const [oid, ...parents] = row.trim().split(' ');
    if (oid) commits.set(oid, parents);
  }
  return commits;
}

/** Git's abbreviations account for collisions even outside main's ancestry. */
function knownCommit(commits: ReadonlyMap<string, string[]>, id = ''): string | undefined {
  for (let length = 7; length <= id.length; length++) {
    const short = id.slice(0, length);
    if (commits.has(short)) return short;
  }
  return undefined;
}
