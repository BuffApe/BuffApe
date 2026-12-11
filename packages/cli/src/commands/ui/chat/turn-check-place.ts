/**
 * Checking one place (the main checkout or the turn's worktree) after the turn. First a read-only
 * look for anything that makes writing unsafe (`placeProblems`); then, only if nothing looked
 * wrong, `settlePlace`: new index flags cleared, HEAD's target, the paths git names (named only),
 * guarded index entries and flags, and the guarded files last, after every git call. Writes are
 * planned and checked as a whole before any is made; a link in the way refuses them all. A guarded
 * path the studio wrote during the turn (`studioWrote`) must end as the studio last wrote it, not
 * as it was at the start, and goes back to those bytes; its index entry must be the noted one or
 * those bytes at stage 0, or it goes back to the noted one and the turn fails.
 */
import { join } from 'node:path';
import {
  blocker,
  type Entry,
  fold,
  MISSING,
  putBack,
  readEntry,
  restorable,
  sameEntry,
  type Walk,
  walk,
} from './turn-check-files.ts';
import {
  headOf,
  type Indexed,
  readIndex,
  setHead,
  statusPaths,
  writeFlags,
  writeIndex,
} from './turn-check-git.ts';
import { type Ident, type OwnFile, ownProblems, sameIdent } from './turn-check-own.ts';
import { type Guard, Refused, type Scope, studioRecord, under } from './turn-check-paths.ts';
import type { GitTool, Repo } from './turn-check-run.ts';
import { endOf, studio, studioIndexed, studioPaths, type Wrote } from './turn-check-studio.ts';

export { Refused } from './turn-check-paths.ts';

export interface Place {
  /** The live name, shown to a person and matched with `studioWrote`; never written through. */
  base: string;
  name: string;
  id: Ident;
  /** The main checkout, or the turn's own worktree. */
  main: boolean;
  scope: Scope;
  guard: Guard;
  skip: string[];
  prefix: string;
  own: OwnFile[];
  /** What git locks or writes in the place's git folder: looked at, never put back. */
  trees: OwnFile[];
  guarded: Map<string, Entry>;
  links: Set<string>;
  /** What git named changed at the start, without bytes: named if it changes again. */
  dirty: Map<string, Entry>;
  index: Map<string, Indexed>;
  /** Paths unmerged at the start. */
  conflicts: Set<string>;
  /** The real repository folder and top every git call is pinned to. */
  pin: { gitDir: string; top: string };
  /** HEAD at the start: its commit, and the branch it named ('' when detached). */
  head?: string;
  ref: string;
  /** The studio's own writes during the turn, shared by every place. */
  wrote: Wrote;
}

export interface TurnCheck {
  undone: string[];
  changedOutside: string[];
  /**
   * What looked unsafe to write past: a link, a moved folder, a case-only rename, or a ref spelled
   * like the default branch or a `refs/replace/` name in another letter case.
   */
  refused: string[];
  /** Places whose check could not finish. */
  unfinished: string[];
  failed: boolean;
}

/** Git pinned to a place's noted real folders. */
export const repoOf = (place: Pick<Place, 'id' | 'pin'>, tool: GitTool): Repo => ({
  tool,
  cwd: place.id.real,
  ...place.pin,
});

type Rules = Pick<Place, 'base' | 'id' | 'guard' | 'scope' | 'skip' | 'wrote'>;

/** Left to the guarded walk, the studio, or the scope. */
export const ignored = async (place: Rules, path: string) =>
  place.guard.path(path) ||
  studioRecord(path) ||
  place.scope(path) ||
  place.skip.some((folder) => under(path, folder)) ||
  (await studio(place, path));

async function guardedProblems(place: Place, now: Walk): Promise<string[]> {
  const problems: string[] = [];
  const noted = new Map([...place.guarded.keys()].map((path) => [fold(path), path]));
  for (const path of now.files.keys()) {
    const spelled = noted.get(fold(path));
    if (spelled !== undefined && spelled !== path) problems.push(path); // a case-only rename
  }
  for (const [key, path] of now.links)
    if (!place.links.has(key) && place.guard.link(path)) problems.push(path);
  for (const path of new Set([...place.guarded.keys(), ...now.files.keys()])) {
    const link = await blocker(place.id.real, path, place.guarded.get(path));
    if (link) problems.push(link);
  }
  return problems;
}

/** Guarded paths not as they must end: as at the start, or as the studio last wrote them. */
function guardedChanges(place: Place, now: Walk): string[] {
  const met = [...new Set([...place.guarded.keys(), ...now.files.keys()])];
  const changed = [...met, ...studioPaths(place, met)].filter(
    (path) => !sameEntry(endOf(place, path), now.files.get(path) ?? MISSING),
  );
  return changed.sort((a, b) => a.length - b.length);
}

/**
 * The read-only look: what is unsafe to write past, the guarded paths that changed, and whether
 * git's own files looked wrong (then no git call runs for the repository).
 */
export async function placeProblems(place: Place) {
  if (!(await sameIdent(place.base, place.id)))
    return { problems: [place.name], changed: [], own: false };
  const now = await walk(place.id.real, place.skip, place.guard);
  const own = await ownProblems(place.own, place.trees);
  const problems = [...own, ...(await guardedProblems(place, now))];
  return {
    problems: [...new Set(problems)],
    changed: guardedChanges(place, now),
    own: !!own.length,
  };
}

interface Step {
  path: string;
  start: Entry;
}

interface Run {
  place: Place;
  repo: Repo;
  result: TurnCheck;
  /** Found changed and not yet settled: named if the check stops. */
  pending: Set<string>;
  index: Map<string, Indexed>;
}

const gitlink = (run: Run, path: string) =>
  [run.place.index.get(path), run.index.get(path)].some((item) => item?.entry.startsWith('160000'));

/** Puts guarded `steps` back; refuses them all if any write would pass a link. */
async function apply(run: Run, steps: Step[]): Promise<void> {
  const { place, result, pending } = run;
  for (const { path } of steps) pending.add(path);
  const exact = new Set([...place.guarded.keys(), ...place.dirty.keys(), ...place.index.keys()]);
  const keys = new Set([...exact].map(fold));
  const writes: Step[] = [];
  const named: string[] = [];
  for (const step of steps)
    if (restorable(step.start) && !gitlink(run, step.path)) writes.push(step);
    else named.push(step.path);
  const problems: string[] = [];
  for (const { path, start } of writes) {
    const link = await blocker(place.id.real, path, start);
    if (link) problems.push(link);
    // Never delete what may be a noted path under another case.
    else if (start.kind === 'missing' && keys.has(fold(path)) && !exact.has(path))
      problems.push(path);
  }
  if (problems.length) throw new Refused([...new Set(problems)]);
  for (const path of named) {
    result.changedOutside.push(path);
    pending.delete(path);
  }
  for (const { path, start } of writes) {
    await putBack(place.id.real, path, start);
    result.undone.push(path);
    pending.delete(path);
  }
}

/** Names what git says changed outside the scope, and noted dirty files that changed again. */
async function nameChanged({ place, repo, result }: Run): Promise<void> {
  const status = await statusPaths(repo, place.prefix);
  for (const path of new Set([...place.dirty.keys(), ...status])) {
    if (await ignored(place, path)) continue;
    const start = place.dirty.get(path);
    if (!start || !sameEntry(start, await readEntry(join(place.id.real, path), () => false)))
      result.changedOutside.push(path);
  }
}

/** A guarded index entry not as it may end: the noted one, or the studio's own bytes at stage 0. */
const indexWatched = (place: Place, path: string, entry?: string) =>
  !studioRecord(path) &&
  !place.skip.some((folder) => under(path, folder)) &&
  place.guard.path(path) &&
  !studioIndexed(place, path, entry);

async function settleIndex(run: Run): Promise<void> {
  const { place, result, repo } = run;
  const { entries: now, conflicts } = await readIndex(repo);
  const fresh = [...conflicts].filter((path) => !place.conflicts.has(path));
  const entries: [string, string | undefined][] = [];
  for (const path of new Set([...place.index.keys(), ...now.keys()])) {
    // Every stage is compared: a conflict's entries too.
    const [start, entry] = [place.index.get(path)?.entry, now.get(path)?.entry];
    if (start === entry) continue;
    if (indexWatched(place, path, entry)) entries.push([path, start]);
    // Staged elsewhere outside the scope (a gitlink the status leaves out): named.
    else if (!(await ignored(place, path))) result.changedOutside.push(path);
  }
  await writeIndex(repo, place.prefix, entries);
  for (const [path] of entries) result.undone.push(path);
  // A conflict new in this turn fails it; one not put back is named.
  const back = new Set(entries.map(([path]) => path));
  result.changedOutside.push(...fresh.filter((path) => !back.has(path)));
  // The start flags go back, on entries that are still there.
  const after = (await readIndex(repo)).entries;
  const lost = (flag: string) =>
    [...place.index]
      .filter(([path, { flags }]) => flags.includes(flag) && after.has(path))
      .filter(([path]) => !after.get(path)?.flags.includes(flag))
      .map(([path]) => path);
  await writeFlags(repo, ['--skip-worktree'], lost('s'));
  await writeFlags(repo, ['--assume-unchanged'], lost('a'));
}

/** Settles a place that looked safe. Throws `Refused`, or on anything it cannot tell. */
export async function settlePlace(
  place: Place,
  tool: GitTool,
  result: TurnCheck,
  pending: Set<string>,
) {
  const repo = repoOf(place, tool);
  // Every path git names is checked before the first write (each reader refuses a bad one).
  const index = await readIndex(repo);
  await statusPaths(repo, place.prefix);
  const run: Run = { place, repo, result, pending, index: index.entries };
  // A flag set during the turn hides edits from git status: clear it before taking the status.
  const fresh = [...run.index]
    .filter(([path, { flags }]) =>
      [...flags].some((flag) => !(place.index.get(path)?.flags ?? '').includes(flag)),
    )
    .map(([path]) => path);
  // One flag per call: update-index applies only the first it is given.
  await writeFlags(repo, ['--no-skip-worktree'], fresh);
  await writeFlags(repo, ['--no-assume-unchanged'], fresh);
  // HEAD back on the branch, or the commit, it named; the branch tips are settled with the refs.
  const head = await headOf(repo);
  if ((head.ref || head.sha) !== (place.ref || place.head)) {
    await setHead(repo, place.ref, place.head);
    result.undone.push('HEAD');
  }
  await nameChanged(run);
  await settleIndex(run);
  // The guarded files last, after every git call.
  const now = await walk(place.id.real, place.skip, place.guard);
  const problems = await guardedProblems(place, now);
  if (problems.length) throw new Refused(problems);
  const steps = guardedChanges(place, now).map((path) => ({ path, start: endOf(place, path) }));
  await apply(run, steps);
}
