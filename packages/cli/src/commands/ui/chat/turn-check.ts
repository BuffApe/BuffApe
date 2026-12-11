/**
 * The after-turn check: the studio notes the refs, the guarded files and the turn's folders before
 * an ACP turn, and compares them after its process tree has exited. Restoring is a convenience;
 * failing the turn is the guarantee.
 * - The repository is fixed at studio start (`repo`) and never found again from a product folder;
 *   every git call is pinned to it. A top or git folder no longer the one noted, or a `.git`
 *   between the product and the top, refuses everything: no git call, no write (turn-check-own.ts).
 * - Every place is looked at read-only first: its real path and identity, git's own files, every
 *   guarded path and each folder above it. A link that was not there, a moved folder or a
 *   case-only rename means nothing is written in that place; the turn fails and names it. A link,
 *   or a file with more than one name, at anything git may lock or write in a git folder refuses
 *   the place, noted or not.
 * - Then git's redirect and config files (includes, grafts, shallow and the commit graph too) go
 *   back, in every place, before any git call. If one cannot, no git call runs and the turn fails;
 *   studio git calls on the repository stay held until they match again (git-hold.ts). From the
 *   note to the check, a studio git call there first compares the config set with its noted copy.
 * - Git runs by its absolute path, with the agent's own environment and git-safety.ts's settings
 *   (turn-check-run.ts). A path git names that could lead outside the place refuses the place.
 * - The refs before any file (turn-check-refs.ts), matched exactly: the default branch and
 *   `refs/replace/` go back as real refs and are read again by their exact names (one not back is
 *   named, with the `.lock` in its way); every local branch's objects on the guarded paths are
 *   hashed, then those behind the tips now; another ref that moved fails the turn when a guarded
 *   path differs. Each checkout's HEAD goes back to the branch, or the commit, it named.
 * - In each place a guarded path goes back to its bytes, mode, kind and index entries (every
 *   stage) at the start, or to the bytes the studio last wrote there (`studioWrote`; its index
 *   entry may then be those bytes at stage 0), written directly (never a checkout or a filter);
 *   other changes outside the scope are named, not restored. A conflict new in the turn fails it.
 * - Only coding, tests and fixes run in a worktree; other work runs in main (`noteTurn` throws).
 *
 * Limits, not watched or not restored:
 * - The agent already runs any code it likes, as the same user, with its own environment.
 * - A process still running after `ended` could move refs or write after the check; the caller
 *   (AC4) kills the turn's process tree first, and on Autopilot the container holds it.
 * - Anything outside the repository: its top folder and its git folder.
 * - Outside the guarded set a change is named only when git sees it: not an edit of the same size
 *   with its time put back, nor a gitignored path. `node_modules` is guarded in main
 *   (`COMMAND_PATHS`) but never walked, so a change there is seen only in the index.
 * - With main's HEAD detached at the note there is no default branch: a branch moved in the turn
 *   is compared as any other ref, on its guarded paths, and named, not put back.
 * - A ref deleted in the turn is compared with the commit the turn started from (deleting another
 *   change's branch with no guarded difference passes). No executable bit on Windows.
 * - `noteTurn` throws on a git error, an include outside the git folder or a held repository; the
 *   caller must not start the turn.
 */
import { basename, relative, resolve } from 'node:path';
import { checkHeld, holdGit, releaseGit } from '../../git-safety.ts';
import { inTree } from './permissions.ts';
import { type Entry, readEntry, walk } from './turn-check-files.ts';
import { headOf, readIndex, statusPaths } from './turn-check-git.ts';
import {
  type Fixed,
  fixRepo,
  heldFiles,
  identify,
  noteOwn,
  repoProblems,
  restoreOwn,
} from './turn-check-own.ts';
import { guardFor, NO_SCOPE, SCOPES, type Work } from './turn-check-paths.ts';
import {
  ignored,
  type Place,
  placeProblems,
  Refused,
  repoOf,
  settlePlace,
  type TurnCheck,
} from './turn-check-place.ts';
import { type Move, noteObjects, type RefNote, readRefs, settleRefs } from './turn-check-refs.ts';
import { closeGit, findGit, type GitFound, type GitTool, openGit } from './turn-check-run.ts';
import { type StudioWrote, type Wrote, wroteKey } from './turn-check-studio.ts';

export { turnCheckLines } from './turn-check-lines.ts';
export { readVerified, readVerifiedSync } from './turn-check-objects.ts';
export type { TurnCheck } from './turn-check-place.ts';
export type { StudioWrote } from './turn-check-studio.ts';

export interface TurnNote {
  repo: Fixed;
  /** Main first: the worktree's git shares main's repository. */
  places: Place[];
  refs: RefNote;
  git: GitFound;
  /**
   * Records a ref move the studio makes itself during the turn (a merge into main, say), in order;
   * a missing side is a ref created or deleted.
   */
  studioMoved: (ref: string, from?: string, to?: string) => void;
  /**
   * Records a guarded file the studio writes itself during the turn (a level file in the main
   * checkout, say): its absolute path below `root` or `folder`, and the bytes it wrote there
   * (undefined when it removed it). The check then expects the last bytes recorded there.
   */
  studioWrote: StudioWrote;
}

export interface NoteInput {
  /** The product's main checkout. */
  root: string;
  /** The turn's own folder: its change worktree (coding, tests, fixes only), or `root`. */
  folder: string;
  work: Work;
  /** The agent's own allowed environment; git gets it, never the studio's. */
  env: Record<string, string>;
  /** The repository, found once at studio start: its real top folder and common git folder. */
  repo: { top: string; gitDir: string };
}

const slash = (path: string) => path.split('\\').join('/');
const WORKTREES = '.ape/worktrees';

type PlaceInput = Pick<Place, 'base' | 'name' | 'main' | 'scope' | 'guard' | 'skip' | 'wrote'>;

async function notePlace(tool: GitTool, fixed: Fixed, input: PlaceInput): Promise<Place> {
  const id = await identify(input.base);
  const { prefix, own, trees, pin } = await noteOwn(fixed, id, input.main, tool);
  const repo = repoOf({ id, pin }, tool);
  const found = await walk(id.real, input.skip, input.guard);
  const dirty = new Map<string, Entry>();
  for (const path of await statusPaths(repo, prefix))
    if (!(await ignored({ ...input, id }, path)))
      dirty.set(path, await readEntry(`${id.real}/${path}`, () => false));
  const { sha, ref } = await headOf(repo);
  const index = await readIndex(repo);
  return {
    ...input,
    id,
    pin,
    prefix,
    own,
    trees,
    guarded: found.files,
    links: new Set(found.links.keys()),
    dirty,
    index: index.entries,
    conflicts: index.conflicts,
    head: sha,
    ref,
  };
}

/** A missing side: nothing, or git's zero object. */
const oid = (value?: string) => (value && !/^0+$/.test(value) ? value : undefined);

/**
 * Takes the note before the turn. Throws when git cannot tell, when the repository looks unsafe,
 * or when work other than coding, tests or fixes is given a worktree; then the turn must not start.
 */
export async function noteTurn(input: NoteInput): Promise<TurnNote> {
  const { root, folder, work, env } = input;
  const wrote: Wrote = new Map();
  const own = resolve(folder) !== resolve(root);
  if (own && !inTree(work)) throw new Error(`${work} runs in the main checkout, not a worktree`);
  const repo = await fixRepo(input.repo, root); // names a planted .git first
  checkHeld(root); // a repository whose last check could not put git's settings back
  const found: GitFound = { exe: await findGit([root, folder]), env: { ...env } };
  const tool = await openGit(found);
  try {
    const main = await notePlace(tool, repo, {
      base: root,
      name: basename(root),
      main: true,
      scope: own ? NO_SCOPE : SCOPES[work],
      guard: guardFor(work, false),
      skip: own ? [slash(relative(root, folder)).toLowerCase(), WORKTREES] : [WORKTREES],
      wrote,
    });
    const places = [main];
    if (own) {
      const name = slash(relative(root, folder));
      const input = { base: folder, name, main: false, scope: SCOPES[work], skip: [], wrote };
      places.push(await notePlace(tool, repo, { ...input, guard: guardFor(work, true) }));
    }
    const turn = places.at(-1) as Place;
    const moves: Move[] = [];
    const tree = own ? basename(turn.pin.gitDir) : undefined;
    const all = await readRefs({ main: repoOf(main, tool), tree: repoOf(turn, tool) }, tree);
    const tips = {
      branch: main.ref,
      guard: main.guard,
      own: { ref: own ? turn.ref : '', guard: turn.guard },
    };
    const objects = await noteObjects(repoOf(main, tool), tips, all);
    const held = places.flatMap((place) => heldFiles(place.own));
    holdGit({ top: repo.top.real, gitDir: repo.gitDir.real }, held);
    return {
      repo,
      places,
      refs: { ...tips, all, start: turn.head, tree, moves, objects },
      git: found,
      studioMoved: (ref, from, to) => {
        moves.push({ ref, from: oid(from), to: oid(to) });
      },
      studioWrote: (path, bytes) => {
        wrote.set(wroteKey(path), { path, bytes: bytes && Buffer.from(bytes) });
      },
    };
  } finally {
    await closeGit(tool);
  }
}

function finish(result: TurnCheck): TurnCheck {
  for (const key of ['undone', 'changedOutside', 'refused', 'unfinished'] as const)
    result[key] = [...new Set(result[key])];
  result.failed = Object.values(result).some((list) => Array.isArray(list) && list.length > 0);
  return result;
}

/**
 * Compares after the turn and puts back what must go back. `ended` settles when the turn's process
 * tree has exited; nothing is read before it.
 */
export async function checkTurn(note: TurnNote, ended: Promise<unknown>): Promise<TurnCheck> {
  await Promise.allSettled([ended]);
  const result: TurnCheck = {
    undone: [],
    changedOutside: [],
    refused: [],
    unfinished: [],
    failed: false,
  };
  // A moved top or git folder, or a `.git` between: no git call, nothing written.
  const stop = await repoProblems(note.repo).catch(() => [note.repo.given.top]);
  if (stop.length) {
    releaseGit(note.repo.gitDir.real, false);
    return finish({ ...result, refused: stop });
  }
  const pending = new Map<Place, Set<string>>();
  // Read-only, in every place, before any write.
  const safe = new Set<Place>();
  let gitOff = false; // git's own files looked wrong somewhere, or could not be put back
  for (const place of note.places) {
    try {
      const { problems, changed, own } = await placeProblems(place);
      pending.set(place, new Set(changed));
      if (problems.length) result.refused.push(...problems);
      else safe.add(place);
      gitOff ||= own;
    } catch {
      result.unfinished.push(place.name);
      gitOff = true;
    }
  }
  const main = note.places[0] as Place;
  // The worktree's git reads main's repository: unsafe there means unsafe here.
  const ready = (place: Place) => safe.has(place) && safe.has(main);
  // Git's redirect and config files go back in every place before any git call.
  for (const place of note.places) {
    if (gitOff || !ready(place)) continue;
    try {
      const own = await restoreOwn(place.own);
      result.undone.push(...own.undone);
      result.changedOutside.push(...own.kept);
      if (own.kept.length) gitOff = true;
    } catch {
      gitOff = true;
    }
  }
  releaseGit(note.repo.gitDir.real, !gitOff && note.places.every(ready));
  const tool = gitOff ? undefined : await openGit(note.git).catch(() => undefined);
  try {
    // The refs before any file; a failed swap means no further git call.
    const tree = note.places[1];
    const repos = tool && {
      main: repoOf(main, tool),
      tree: tree && ready(tree) ? repoOf(tree, tool) : undefined,
    };
    const refsOk =
      !!repos &&
      ready(main) &&
      (await settleRefs(note.refs, repos, result).then(
        () => true,
        () => false,
      ));
    for (const place of note.places) {
      const known = pending.get(place) ?? new Set<string>();
      if (!safe.has(place)) {
        result.changedOutside.push(...known);
        continue;
      }
      try {
        if (!ready(place) || !tool || !refsOk) throw new Error('git cannot run safely here');
        await settlePlace(place, tool, result, known);
      } catch (error) {
        // A path made only of dots and slashes names the place instead.
        if (error instanceof Refused)
          result.refused.push(
            ...error.paths.map((path) => (/^[./]*$/.test(path) ? place.name : path)),
          );
        else result.unfinished.push(place.name);
        result.changedOutside.push(...known); // found changed and left as they are
      }
    }
  } finally {
    if (tool) await closeGit(tool);
  }
  return finish(result);
}
