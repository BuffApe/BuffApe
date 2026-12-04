// Which linked worktrees can go, and removing them. A worktree goes only when its branch is merged
// into main, nothing in it is uncommitted, and no studio turn or process holds its path; any doubt
// keeps it. Branches are never deleted. `ape worktrees` and the studio's sweep share this.
import { realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { defaultMergeTools, dirty, type MergeGit } from './change-merge.ts';
import { removeCheckout, removeWorktree } from './change-merge-remove.ts';
import { mainCommit } from './main-ref.ts';
import { pathsHeld, processPlaces } from './process-paths.ts';
import { treeBusy } from './ui/chat/orphans.ts';
import { ChatStore } from './ui/chat/store.ts';
import { workingTree } from './ui/chat/worktree.ts';
import { mergedBranches } from './ui/merged-branches.ts';

/** Why a worktree stays. */
export type Kept = 'unmerged' | 'dirty' | 'inUse' | 'unknown';

export interface LinkedTree {
  path: string;
  /** Absent for a detached HEAD. */
  branch?: string;
  head?: string;
  /** The change id when the branch is a change's (`change/C-001-...`). */
  change?: string;
  locked?: true;
  prunable?: true;
}

export interface TreeFact extends LinkedTree {
  /** `merged`: merged, clean and unused, so it may go; `removed` once it went. */
  state: 'merged' | 'removed' | Kept;
}

/** Every linked worktree (`git worktree list --porcelain -z`), without the main working tree. */
export function linkedTrees(porcelain: string): LinkedTree[] {
  const records = porcelain.split('\0\0').map((record) => record.split('\0').filter(Boolean));
  return records.slice(1).flatMap((fields) => {
    const path = fields.find((line) => line.startsWith('worktree '))?.slice(9);
    if (!path || fields.includes('bare')) return [];
    const branch = fields.find((line) => line.startsWith('branch refs/heads/'))?.slice(18);
    const head = fields.find((line) => line.startsWith('HEAD '))?.slice(5);
    const change = branch && /^change\/(C-\d{3,})-[a-z0-9][a-z0-9-]*$/.exec(branch)?.[1];
    return [
      {
        path,
        ...(branch ? { branch } : {}),
        ...(head ? { head } : {}),
        ...(change ? { change } : {}),
        ...(fields.some((line) => line === 'locked' || line.startsWith('locked '))
          ? { locked: true as const }
          : {}),
        ...(fields.some((line) => line === 'prunable' || line.startsWith('prunable '))
          ? { prunable: true as const }
          : {}),
      },
    ];
  });
}

type Git = MergeGit;
/** Which of these folders something is using; throwing means "can't tell", so all are in use. */
export type Holders = (root: string, paths: readonly string[]) => Promise<Set<string>>;

const samePath = (a: string, b: string) => {
  const norm = (path: string) => {
    const plain = resolve(path).replaceAll('\\', '/');
    return process.platform === 'win32' ? plain.toLowerCase() : plain;
  };
  return norm(a) === norm(b);
};

const isInside = (child: string, folder: string) => {
  const rel = relative(resolve(folder), resolve(child));
  return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel);
};

/** A studio chat whose turn is running, or recorded as still holding the tree. */
async function studioHolds(store: ChatStore, root: string, path: string): Promise<boolean> {
  for (const chat of store.all()) {
    const tree = workingTree(root, chat);
    if (!samePath(tree, path)) continue;
    if (chat.state === 'running' || (await treeBusy(store, root, tree))) return true;
  }
  return false;
}

/** The folders of `paths` a studio turn holds. */
export async function studioHeld(root: string, paths: readonly string[]): Promise<Set<string>> {
  const store = new ChatStore(root);
  const held = new Set<string>();
  for (const path of paths) if (await studioHolds(store, root, path)) held.add(path);
  return held;
}

/** The studio's turns, then every process's command line and (where readable) working folder. */
export const defaultHolders: Holders = async (root, paths) => {
  const held = await studioHeld(root, paths);
  for (const path of pathsHeld(paths, await processPlaces())) held.add(path);
  // This process's own folder too: a worktree cannot be removed from inside it.
  for (const path of paths)
    if (samePath(path, process.cwd()) || isInside(process.cwd(), path)) held.add(path);
  return held;
};

async function gitFolder(root: string, git: Git): Promise<string> {
  const common = await git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  return resolve(common.trim()).replaceAll('\\', '/').toLowerCase();
}

/** Each linked worktree's state, read only. Never throws; what cannot be read is `unknown`. */
export async function treeFacts(
  root: string,
  { git = defaultMergeTools.git, holders = defaultHolders } = {},
): Promise<TreeFact[]> {
  let trees: LinkedTree[];
  try {
    trees = linkedTrees(await git(root, ['worktree', 'list', '--porcelain', '-z']));
  } catch {
    return [];
  }
  const [merged, inside] = await Promise.all([
    mainCommit(root, git)
      .then((main) => mergedBranches(main, (args) => git(root, args)))
      .catch(() => undefined),
    gitFolder(root, git).catch(() => undefined),
  ]);
  const facts: TreeFact[] = [];
  for (const tree of trees)
    facts.push({ ...tree, state: await stateOf(tree, git, merged, inside) });
  const free = facts.filter((fact) => fact.state === 'merged').map((fact) => fact.path);
  if (!free.length) return facts;
  const held = await holders(root, free).catch(() => new Set(free));
  return facts.map((fact) => (held.has(fact.path) ? { ...fact, state: 'inUse' } : fact));
}

async function stateOf(
  tree: LinkedTree,
  git: Git,
  merged: ReadonlyMap<string, string> | undefined,
  gitDir: string | undefined,
): Promise<TreeFact['state']> {
  if (tree.prunable || !merged || !gitDir) return 'unknown';
  // A locked worktree, or a merge's own temporary checkout inside `.git`, is somebody's.
  const where = resolve(tree.path).replaceAll('\\', '/').toLowerCase();
  if (tree.locked || where.startsWith(`${gitDir}/`)) return 'inUse';
  try {
    if (await dirty(tree.path, git)) return 'dirty';
  } catch {
    return 'unknown';
  }
  // Only a tip brought into main by a merge counts: a new branch still at main's tip is not merged.
  return tree.branch && tree.head && merged.get(tree.branch) === tree.head ? 'merged' : 'unmerged';
}

const removalState = (reason: string): Kept =>
  reason === 'dirty' || reason === 'unmerged' ? reason : reason === 'busy' ? 'inUse' : 'unknown';

/** Remove each `merged` fact's worktree with the safe removal; the rest are returned unchanged. */
export async function removeMerged(
  root: string,
  facts: readonly TreeFact[],
  tools: { git: MergeGit } = defaultMergeTools,
): Promise<TreeFact[]> {
  const out: TreeFact[] = [];
  for (const fact of facts) {
    if (fact.state !== 'merged') {
      out.push(fact);
      continue;
    }
    // A change's worktree goes under the merge lock, so no merge reads it meanwhile.
    const result = fact.change
      ? await removeWorktree(root, fact.change, { ...defaultMergeTools, ...tools })
      : await removeCheckout(root, fact.path, tools).catch(() => ({ ok: false, reason: 'held' }));
    out.push({ ...fact, state: result.ok ? 'removed' : removalState(result.reason) });
  }
  return out;
}

/** True when `path` is in `<root>/.ape/worktrees/`, by its real path. */
function studioTree(root: string, path: string): boolean {
  try {
    const real = realpathSync.native(path);
    return samePath(resolve(real, '..'), resolve(realpathSync.native(root), '.ape', 'worktrees'));
  } catch {
    return false;
  }
}

const kept = new Map<string, Map<string, Kept>>();
const sweeping = new Map<string, Promise<TreeFact[]>>();

/** The last sweep's reason for keeping a merged worktree (in use, or its removal failed). */
export const keptAfterSweep = (root: string, path: string): Kept | undefined =>
  kept.get(resolve(root))?.get(path);

/**
 * The studio's sweep of its own change worktrees (`.ape/worktrees/<change>`): each merged, clean,
 * unused one is removed; the rest stay, and why is kept for the Work page. One at a time per root.
 */
export function sweepStudio(root: string, holders: Holders = defaultHolders): Promise<TreeFact[]> {
  const key = resolve(root);
  const running = sweeping.get(key);
  if (running) return running;
  const sweep = (async () => {
    const facts = (await treeFacts(root, { holders })).filter(
      (fact) => fact.change && studioTree(root, fact.path),
    );
    const after = await removeMerged(root, facts);
    kept.set(
      key,
      new Map(
        after.flatMap((f) =>
          f.state === 'removed' || f.state === 'merged' ? [] : [[f.path, f.state]],
        ),
      ),
    );
    return after;
  })()
    .catch(() => [])
    .finally(() => sweeping.delete(key));
  sweeping.set(key, sweep);
  return sweep;
}

const studios = new Set<string>();

/** A running studio sweeps when it starts and after each merge (`sweepAfterMerge`). */
export function startSweeps(root: string): void {
  studios.add(resolve(root));
  void sweepStudio(root);
}

/** After a merge went through: sweep, when this process runs the studio for `root`. */
export function sweepAfterMerge(root: string): void {
  if (studios.has(resolve(root))) void sweepStudio(root);
}
