import type { WorkFacts } from '@buffcore/contracts/workbench';
import { clashEntities } from '../change-clash.ts';
import { readChanges } from '../change-file.ts';
import { mergingChange } from '../change-merge.ts';
import { fourAtATime } from '../change-screens.ts';
import { mainCommit } from '../main-ref.ts';
import { hostGit } from '../safe-git.ts';
import { keptAfterSweep, linkedTrees } from '../worktree-sweep.ts';
import { autoChoiceFacts } from './autopilot-facts.ts';
import { mergeHeld, mergeHoldPathAsync } from './merge-hold.ts';
import { mergedBranches } from './merged-branches.ts';

type Worktree = WorkFacts['worktrees'][number];
type Git = (args: string[], cwd?: string) => Promise<string>;
const gitAt =
  (root: string): Git =>
  (args, cwd = root) =>
    hostGit(cwd, args, { timeout: 10_000 });

function trees(porcelain: string) {
  return porcelain.split('\0\0').flatMap((record) => {
    const fields = record.split('\0');
    const path = fields.find((line) => line.startsWith('worktree '))?.slice(9);
    const branch = fields.find((line) => line.startsWith('branch refs/heads/'))?.slice(18);
    const head = fields.find((line) => line.startsWith('HEAD '))?.slice(5);
    const change = branch && /^change\/(C-\d{3,})-[a-z0-9][a-z0-9-]*$/.exec(branch)?.[1];
    return path && branch && change && head ? [{ change, branch, path, head }] : [];
  });
}

function uncommitted(status: string): number {
  const entries = status.split('\0').filter(Boolean);
  let count = 0;
  for (let i = 0; i < entries.length; i++) {
    count++;
    if (/[RC]/.test(entries[i]?.slice(0, 2) ?? '')) i++;
  }
  return count;
}

async function supportsMerge(git: Git): Promise<boolean> {
  const version = /git version (\d+)\.(\d+)/.exec(await git(['--version']));
  return Boolean(
    version && (Number(version[1]) > 2 || (Number(version[1]) === 2 && Number(version[2]) >= 38)),
  );
}

async function mergeState(git: Git, main: string, branch: string): Promise<Worktree['merge']> {
  try {
    await git(['merge-tree', '--write-tree', main, branch]);
    return 'clean';
  } catch (error) {
    // merge-tree's exit 1 is a conflict; usage, missing refs and unrelated histories are unknown.
    return (error as { code?: unknown }).code === 1 ? 'conflict' : 'unknown';
  }
}

// An on-demand preview can reuse Work's answer for these exact commits without running merge-tree.
const recentMerges = new Map<string, Worktree['merge']>();
const mergeKey = (root: string, branch: string, main: string, head: string) =>
  `${root}\0${branch}\0${main}\0${head}`;
export const worktreeMerge = (
  root: string,
  branch: string,
  main: string,
  head: string,
): Worktree['merge'] => recentMerges.get(mergeKey(root, branch, main, head)) ?? 'unknown';

function rememberMerge(
  root: string,
  branch: string,
  main: string,
  head: string,
  merge: Worktree['merge'],
) {
  const key = mergeKey(root, branch, main, head);
  recentMerges.delete(key);
  recentMerges.set(key, merge);
  if (recentMerges.size > 256) {
    const oldest = recentMerges.keys().next().value;
    if (oldest !== undefined) recentMerges.delete(oldest);
  }
}

// A worktree whose branch main holds at this exact commit is read again only after a while (new
// uncommitted work in it shows then); `merged` already means it was clean, a dirty one is never kept: its status and counts cost two processes each.
const SETTLED_MS = 120_000;
const settled = new Map<string, { at: number; fact: Worktree }>();
const settledKey = (path: string, main: string, head: string) => `${path}\0${main}\0${head}`;
function settledFact(path: string, main: string, head: string): Worktree | undefined {
  const key = settledKey(path, main, head);
  const known = settled.get(key);
  if (known && Date.now() - known.at < SETTLED_MS) return known.fact;
  settled.delete(key);
}

function rememberSettled(key: string, fact: Worktree) {
  settled.delete(key);
  settled.set(key, { at: Date.now(), fact });
  if (settled.size > 256) {
    const oldest = settled.keys().next().value;
    if (oldest !== undefined) settled.delete(oldest);
  }
}

async function facts(
  root: string,
  { head, ...tree }: ReturnType<typeof trees>[number],
  git: Git,
  main: string | undefined,
  merged: ReadonlyMap<string, string> | undefined,
) {
  let dirty = 0;
  const known = main && merged?.get(tree.branch) === head && settledFact(tree.path, main, head);
  if (known && main) {
    rememberMerge(root, tree.branch, main, head, 'merged');
    return known;
  }
  try {
    dirty = uncommitted(
      await git(['status', '--porcelain=v1', '-z', '--untracked-files=all'], tree.path),
    );
    if (!main) return { ...tree, ahead: 0, behind: 0, merge: 'unknown' as const, dirty };
    const counts = (await git(['rev-list', '--left-right', '--count', `${main}...${head}`])).trim();
    if (!/^\d+\s+\d+$/.test(counts)) throw new Error('Invalid revision counts');
    const [behind = 0, ahead = 0] = counts.split(/\s+/).map(Number);
    const merge = !merged
      ? 'unknown'
      : merged.get(tree.branch) === head && dirty === 0
        ? 'merged'
        : await mergeState(git, main, head);
    rememberMerge(root, tree.branch, main, head, merge);
    const fact = { ...tree, ahead, behind, merge, dirty, revision: `${main}:${head}` };
    if (merge === 'merged') rememberSettled(settledKey(tree.path, main, head), fact);
    return fact;
  } catch {
    return { ...tree, ahead: 0, behind: 0, merge: 'unknown' as const, dirty };
  }
}

/** Never checks out a branch or writes HEAD/the index. The injectable Git runner also tests old Git. */
export async function listWorktrees(
  root: string,
  git: Git = gitAt(root),
  listing?: string,
): Promise<Worktree[]> {
  const listed = trees(listing ?? (await git(['worktree', 'list', '--porcelain', '-z'])));
  if (!listed.length) return [];
  const [main, supported] = await Promise.all([
    mainCommit(root, (cwd, args) => git(args, cwd)).catch(() => undefined),
    supportsMerge(git).catch(() => false),
  ]);
  const merged =
    main && supported ? await mergedBranches(main, git).catch(() => undefined) : undefined;
  return fourAtATime(listed, (tree) => facts(root, tree, git, main, merged));
}

/** A merged worktree still here says why the last sweep kept it. */
function withKept(root: string, tree: Worktree): Worktree {
  const kept = tree.merge === 'merged' ? keptAfterSweep(root, tree.path) : undefined;
  return kept === 'inUse' || kept === 'unknown' ? { ...tree, kept } : tree;
}

/** Every linked worktree that is no change's, by path and branch, from the listing already read. */
function otherWorktrees(listing: string) {
  return linkedTrees(listing)
    .filter((tree) => !tree.change)
    .map(({ path, branch }) => ({ path, ...(branch ? { branch } : {}) }));
}

/** Only changes with an active, unmerged worktree take part in clash warnings. */
export async function workFacts(
  root: string,
  hostedAuthority = false,
): Promise<WorkFacts | undefined> {
  try {
    // One listing serves both readers, so a refresh reads it no more often than before.
    const git = gitAt(root);
    const listing = await git(['worktree', 'list', '--porcelain', '-z']);
    const worktrees = (await listWorktrees(root, git, listing)).map((tree) => withKept(root, tree));
    const changes = (await readChanges(root)).changes;
    const active = worktrees.filter((tree) => tree.merge !== 'merged');
    const inFlight = await Promise.all(
      active.map(async (tree) => {
        const local = (await readChanges(tree.path)).changes;
        return (
          local.find((change) => change.id === tree.change) ??
          changes.find((change) => change.id === tree.change)
        );
      }),
    );
    const found = inFlight.filter((change) => change !== undefined);
    const warnings = found.flatMap((a, i) =>
      found.slice(i + 1).flatMap((b) => {
        const entities = clashEntities(a, b);
        const shared = [...new Set(entities.map((entity) => entity.name))].sort();
        return shared.length ? [{ a: a.id, b: b.id, shared, entities }] : [];
      }),
    );
    const autopilot = await autoChoiceFacts(root, hostedAuthority);
    return {
      worktrees,
      clashes: warnings,
      merging: await mergingChange(root),
      others: otherWorktrees(listing),
      autopilotMergeHeld: mergeHeld(await mergeHoldPathAsync(root)),
      ...(autopilot?.length ? { autopilot } : {}),
    };
  } catch {
    // The optional field stays absent when Git/files cannot be read; the page shows Unknown.
    return undefined;
  }
}
