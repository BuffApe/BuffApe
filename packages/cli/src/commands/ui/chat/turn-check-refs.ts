/**
 * The refs the after-turn check watches. Every ref is noted before the turn: `for-each-ref` lists
 * packed and loose refs, `refs/replace/` included, real or symbolic, and the turn's worktree adds
 * its own (`refs/worktree/`, `refs/bisect/`, `refs/rewritten/`), named `worktrees/<id>/<ref>` as
 * git names them. Names are matched exactly, byte for byte. After the turn, before any file:
 * - a ref spelled like the default branch or a `refs/replace/` name in another letter case (on
 *   Windows and macOS, the same loose file) is named and never written through; so is a studio
 *   move whose noted value, moves (`studioMoved`) and current value do not chain exactly;
 * - first, the default branch (the one main's HEAD named) and anything under `refs/replace/` go
 *   back with a compare-and-swap, as real refs, and the turn fails. The refs are read again: one
 *   not back, like a failed swap, is named (with a `.lock` in its way) and stops every git call;
 * - the default branch and each noted `refs/replace/` name are resolved again with
 *   `rev-parse --verify` on their exact full names, as git reads them: a loose name in another
 *   case shadowing a packed one is caught there, and stops every git call;
 * - the objects noted on the guarded paths of every local branch are hashed, then those behind the
 *   tips now new (turn-check-objects.ts); one forged stops every git call;
 * - any other ref that moved fails the turn when a guarded path differs between its noted and its
 *   current commit, and is left as it is: the turn's own branch with the turn's guard, every other
 *   ref with main's. A side that is missing counts as the commit the turn started from.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { type Along, forgedIn, walk } from './turn-check-objects.ts';
import type { Guard } from './turn-check-paths.ts';
import type { TurnCheck } from './turn-check-place.ts';
import { git, type Repo, text } from './turn-check-run.ts';

/** A move the studio made itself during the turn; a missing side is a ref created or deleted. */
export interface Move {
  ref: string;
  from?: string;
  to?: string;
}

/** A ref's object, and the ref it names when it is symbolic ('' for a real ref). */
export interface Ref {
  sha: string;
  sym: string;
}

export interface RefNote {
  /** Every ref before the turn. */
  all: Map<string, Ref>;
  /** The branch main's HEAD named ('' when detached). */
  branch: string;
  /** The commit the turn's own place started from. */
  start?: string;
  /** Main's guard: every ref but the turn's own branch is compared with it. */
  guard: Guard;
  /** The turn's own branch in its worktree ('' when the turn runs in main), and its guard. */
  own: { ref: string; guard: Guard };
  /** The turn's worktree, whose own refs are read too. */
  tree?: string;
  /** The studio's own moves during the turn, in order. */
  moves: Move[];
  /** The objects on the guarded paths of every local branch. */
  objects: Along;
}

/** Where refs are read: main's repository, and the turn's worktree when it can be read. */
export interface RefRepos {
  main: Repo;
  tree?: Repo;
}

const FORMAT = '--format=%(objectname) %(refname) %(symref)';
const PER_WORKTREE = ['refs/worktree', 'refs/bisect', 'refs/rewritten'];

async function list(repo: Repo, refs: Map<string, Ref>, prefix = '', patterns: string[] = []) {
  for (const line of (await text(repo, ['for-each-ref', FORMAT, ...patterns])).split(/\r?\n/)) {
    const [sha, ref, sym = ''] = line.split(' ');
    if (sha && ref) refs.set(prefix + ref, { sha, sym });
  }
}

export async function readRefs(repos: RefRepos, tree?: string): Promise<Map<string, Ref>> {
  const refs = new Map<string, Ref>();
  await list(repos.main, refs);
  if (repos.tree && tree) await list(repos.tree, refs, `worktrees/${tree}/`, PER_WORKTREE);
  return refs;
}

/** What a ref holds, for comparing: its object, or `ref: <name>` when symbolic. */
const value = (ref?: Ref) => ref && (ref.sym ? `ref: ${ref.sym}` : ref.sha);

function chains(from: string | undefined, moves: Move[], to: string | undefined): boolean {
  let at = from;
  for (const move of moves) {
    if (move.from !== at) return false;
    at = move.to;
  }
  return at === to;
}

/** Which refs go back (`kept`), and which are spelled like one in another case (`variant`). */
function kinds(note: RefNote) {
  const { branch } = note;
  const fold = (ref: string) => ref.toLowerCase();
  const kept = (ref: string) => (!!branch && ref === branch) || ref.startsWith('refs/replace/');
  const near = (ref: string) =>
    (!!branch && fold(ref) === fold(branch)) || fold(ref).startsWith('refs/replace/');
  const known = new Set([...note.all.keys(), branch].filter(Boolean));
  const folded = new Set([...known].map(fold));
  // Never written through: a ref that is not one that goes back, or a new one folding to a noted one.
  const variant = (ref: string) =>
    near(ref) && (!kept(ref) || (!known.has(ref) && folded.has(fold(ref))));
  return { kept, variant };
}

/** Guarded paths that differ between two commits; with one missing, every guarded path held. */
async function guardedPaths(repo: Repo, guard: Guard, from?: string, to?: string) {
  if (from === to) return [];
  const args =
    from && to
      ? ['diff-tree', '-r', '--name-only', '--no-renames', '-z', from, to]
      : ['ls-tree', '-r', '--name-only', '-z', (from ?? to) as string];
  return (await text(repo, args)).split('\0').filter((path) => path && guard.path(path));
}

/** Settles every ref. Throws when a swap fails or a ref is not back: no git call may follow. */
export async function settleRefs(note: RefNote, repos: RefRepos, result: TurnCheck): Promise<void> {
  const repo = repos.main;
  const tree = repos.tree ? note.tree : undefined;
  const now = await readRefs(repos, tree);
  // The worktree's own refs are compared only when they could be read.
  const noted = new Map([...note.all].filter(([ref]) => tree || !ref.startsWith('worktrees/')));
  const studio = (ref: string) => note.moves.filter((move) => move.ref === ref);
  const { kept, variant } = kinds(note);
  const back: string[] = [];
  const others: string[] = [];
  for (const ref of new Set([...noted.keys(), ...now.keys()])) {
    const [from, to] = [value(noted.get(ref)), value(now.get(ref))];
    const moves = studio(ref);
    if (from === to && !moves.length) continue;
    if (variant(ref)) result.refused.push(ref);
    else if (moves.length) {
      if (!chains(from, moves, to)) result.changedOutside.push(ref);
    } else if (!kept(ref)) others.push(ref);
    else if (noted.get(ref)?.sym)
      result.changedOutside.push(ref); // cannot go back as noted
    else back.push(ref);
  }
  // The default branch and refs/replace/ first: a broken ref elsewhere cannot keep them forged.
  for (const ref of back) {
    const [from, to] = [noted.get(ref), now.get(ref)];
    const swap = from ? [ref, from.sha, to?.sha ?? ''] : ['-d', ref, to?.sha as string];
    await git(repo, ['update-ref', '--no-deref', ...swap]).catch((error) => {
      result.refused.push(...named(repo, [ref]));
      throw error;
    });
    result.undone.push(ref);
  }
  const after = await readRefs(repos, tree);
  const wrong = [...new Set([...noted.keys(), ...after.keys()])].filter(
    (ref) => kept(ref) && !studio(ref).length && value(noted.get(ref)) !== value(after.get(ref)),
  );
  // As git resolves the exact names: a loose `Main` can shadow a packed `main` on Windows and macOS.
  for (const ref of new Set([note.branch, ...noted.keys()]))
    if (kept(ref) && !studio(ref).length && !noted.get(ref)?.sym) {
      const sha = await text(repo, ['rev-parse', '--verify', '-q', ref]).catch(() => '');
      if (sha.trim() !== (noted.get(ref)?.sha ?? '')) wrong.push(ref);
    }
  if (wrong.length) {
    result.refused.push(...named(repo, wrong));
    throw new Error(`not back: ${wrong.join(', ')}`);
  }
  await checkObjects(note, repo, after, result);
  for (const ref of others) {
    const guard = ref === note.own.ref ? note.own.guard : note.guard;
    const [from, to] = [noted.get(ref)?.sha ?? note.start, now.get(ref)?.sha ?? note.start];
    for (const path of await guardedPaths(repo, guard, from, to))
      result.changedOutside.push(`${ref}:${path}`);
  }
}

/** Refs not put back, each with the `.lock` in its way when there is one. */
const named = (repo: Repo, refs: string[]) =>
  refs.flatMap((ref) => {
    const lock = `${ref}.lock`;
    return repo.gitDir && existsSync(join(repo.gitDir, lock)) ? [ref, lock] : [ref];
  });

type Tips = Pick<RefNote, 'branch' | 'guard' | 'own'>;

/** Local branch tips, real refs only, by guard: the turn's own branch with its own, others main's. */
function tips(note: Tips, refs: Map<string, Ref>, only?: (ref: string) => boolean) {
  const groups: [Guard, [string, string][]][] = [
    [note.guard, []],
    [note.own.guard, []],
  ];
  const heads = [...refs].filter(([ref, { sym }]) => ref.startsWith('refs/heads/') && !sym);
  // The default branch first, so an object it shares is named there.
  heads.sort(([a], [b]) => Number(b === note.branch) - Number(a === note.branch));
  for (const [ref, { sha }] of heads)
    if (!only || only(ref)) groups[ref === note.own.ref ? 1 : 0]?.[1].push([ref, sha]);
  return groups;
}

/** Before the turn: the objects on the guarded paths of every local branch (turn-check-objects.ts). */
export async function noteObjects(repo: Repo, note: Tips, refs: Map<string, Ref>) {
  const noted: Along = new Map();
  for (const [guard, group] of tips(note, refs))
    for (const [id, at] of (await walk(repo, group, guard)).met)
      if (!noted.has(id)) noted.set(id, at);
  return noted;
}

/**
 * The objects noted before the turn, then those behind the default branch, the turn's own branch
 * and every local branch that moved, as they are now; names a forged one, and throws.
 */
async function checkObjects(note: RefNote, repo: Repo, refs: Map<string, Ref>, result: TurnCheck) {
  const found = await forgedIn(repo, note.objects);
  const now = (ref: string) =>
    ref === note.branch || ref === note.own.ref || refs.get(ref)?.sha !== note.all.get(ref)?.sha;
  for (const [guard, group] of found.length ? [] : tips(note, refs, now))
    found.push(...(await walk(repo, group, guard)).forged);
  result.changedOutside.push(...found);
  if (found.length) throw new Error('an object does not match its id');
}
