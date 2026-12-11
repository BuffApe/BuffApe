/**
 * The studio's side while ACP turns run on a repository, found by its real common git folder:
 * - each open turn's after-turn check hears the studio's own guarded writes (`noteStudioWrite`),
 *   those made while its note was still being taken included;
 * - one ACP turn runs on a repository at a time: another one doesn't open there (`TurnOpen`);
 * - the studio's merges into main wait until no ACP turn runs there (`heldMainMove`), and no ACP
 *   turn starts while one moves main;
 * - a save onto main, which a person cannot be made to wait for, is told to each open turn's check
 *   as the studio's own move before the ref moves (`toldMainMove`); no turn starts meanwhile.
 * - the studio's authority reads of main read at the commit the turn noted, or the studio's last
 *   move of it (`pinnedMain`), never main by name, which the agent may have moved;
 * - a repository whose check could not finish grants nothing until a person looks
 *   (`blockAuthority`): held in memory, so a restart of the studio, after checking its files,
 *   clears it.
 * The pin and the block are found from any folder in the repository (a change worktree, a product
 * subfolder) by its common git folder (repo-of.ts), never by the folder's own path.
 * In this process only: a merge or save by another process during a turn is the agent's to the
 * check, which puts main back and fails the turn.
 */
import { realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { MAIN_REF } from '../../main-ref.ts';
import { checkoutOf } from '../../repo-of.ts';
import type { TurnNote } from './turn-check.ts';
import { under } from './turn-check-paths.ts';
import { wroteKey } from './turn-check-studio.ts';

type Wrote = [path: string, bytes: Buffer | undefined];
type Moved = [ref: string, from: string | undefined, to: string | undefined];

interface Turn {
  /** The repository's common git folder, as `repoKey` gives it. */
  key: string;
  /** Main's commit as noted, then as the studio moved it. */
  main?: string;
  note?: TurnNote;
  /** Until the note is taken. */
  wrote: Wrote[];
  moved: Moved[];
}

const turns = new Set<Turn>();
const blocked = new Set<string>();
const fold = (path: string) =>
  ['win32', 'darwin'].includes(process.platform) ? path.toLowerCase() : path;
const moving = new Map<string, number>();
/** Moves of main whose repository is not known (no turn was open, or git could not tell). */
let unkeyed = 0;
let waiters: (() => void)[] = [];

function wake(): void {
  const woken = waiters;
  waiters = [];
  for (const done of woken) done();
}

/** Waits until `ready`, then `take`s in the same step, so nothing slips in between. */
async function when(ready: () => boolean, take: () => void): Promise<void> {
  while (!ready()) await new Promise<void>((done) => waiters.push(done));
  take();
}

/** The repository's key: its common git folder's real path, in one letter case where names fold. */
export async function repoKey(gitDir: string): Promise<string> {
  const real = await realpath(gitDir).catch(() => resolve(gitDir));
  return fold(real);
}

/** The key of the repository `folder` is in (repo-of.ts); a folder in none keys by its own path. */
const keyOf = (folder: string) => {
  const found = checkoutOf(folder);
  return found ? fold(found.gitDir) : `folder:${fold(resolve(folder))}`;
};

const busy = (key: string) => [...turns].some((turn) => turn.key === key);
const add = (key: string, by: number) => {
  const count = (moving.get(key) ?? 0) + by;
  if (count > 0) moving.set(key, count);
  else moving.delete(key);
};

export interface MainHold {
  /** The turn's note, once taken: the studio's writes and moves so far reach it, then the rest. */
  noted(note: TurnNote): void;
  close(): void;
}

/** Another ACP turn is open on the repository: one runs there at a time. */
export class TurnOpen extends Error {
  constructor() {
    super('another ACP turn is open on this repository');
  }
}

/**
 * An ACP turn opening: waits for a move of main to finish, then holds the merges until `close`.
 * Throws `TurnOpen`, holding nothing, while another ACP turn is open on the repository.
 */
export async function holdMain(gitDir: string): Promise<MainHold> {
  const turn: Turn = { key: await repoKey(gitDir), wrote: [], moved: [] };
  let open = false;
  await when(
    () => !moving.get(turn.key) && !unkeyed,
    () => {
      open = busy(turn.key);
      if (!open) turns.add(turn);
    },
  );
  if (open) throw new TurnOpen();
  return {
    noted: (note) => {
      turn.note = note;
      turn.main = note.refs.all.get(MAIN_REF)?.sha;
      for (const [path, bytes] of turn.wrote.splice(0)) note.studioWrote(path, bytes);
      for (const [ref, from, to] of turn.moved.splice(0)) note.studioMoved(ref, from, to);
    },
    close: () => {
      if (turns.delete(turn)) wake();
    },
  };
}

/** The studio wrote a guarded file (`bytes` undefined: removed it); every open turn hears it. */
export function noteStudioWrite(path: string, bytes: string | Uint8Array | undefined): void {
  if (!turns.size) return;
  const value = bytes === undefined ? undefined : Buffer.from(bytes);
  for (const turn of turns)
    if (turn.note) turn.note.studioWrote(resolve(path), value);
    else turn.wrote.push([resolve(path), value]);
}

/** What an open turn's check expects at a path: its bytes (undefined: absent), or `unknown`. */
export type Expected = { bytes: Buffer | undefined } | 'unknown';

/**
 * What the check of the ACP turn open on `root`'s repository expects at `path` now: the studio's
 * last write there, else the path as noted; undefined when no turn there watches it.
 */
export function studioExpected(root: string, path: string): Expected | undefined {
  if (!turns.size) return undefined;
  const key = keyOf(root);
  const at = wroteKey(path);
  for (const turn of turns) {
    if (turn.key !== key) continue;
    if (!turn.note) {
      const last = turn.wrote.findLast(([wrote]) => wroteKey(wrote) === at);
      return last ? { bytes: last[1] } : 'unknown';
    }
    const place = turn.note.places.findLast((one) => {
      const rel = relative(one.base, resolve(path));
      return !!rel && !rel.startsWith('..') && !isAbsolute(rel);
    });
    if (!place) return undefined;
    const wrote = place.wrote.get(at);
    if (wrote) return { bytes: wrote.bytes };
    const rel = relative(place.base, resolve(path)).split('\\').join('/');
    if (!place.guard.path(rel) || place.skip.some((skip) => under(rel, skip))) return undefined;
    const start = [...place.guarded].find(([noted]) => fold(noted) === fold(rel))?.[1];
    if (!start || start.kind === 'missing') return { bytes: undefined };
    return start.kind === 'file' && start.bytes ? { bytes: start.bytes } : 'unknown';
  }
}

/** Takes back the studio's writes at `path` that open turns on `root`'s repository recorded. */
export function forgetStudioWrite(root: string, path: string): void {
  const key = keyOf(root);
  const at = wroteKey(path);
  for (const turn of turns) {
    if (turn.key !== key) continue;
    turn.wrote = turn.wrote.filter(([wrote]) => wroteKey(wrote) !== at);
    for (const place of turn.note?.places ?? []) place.wrote.delete(at);
  }
}

/** One move of main, claimed under `key` (or unkeyed) until it ends. */
async function claimed<T>(key: string | undefined, move: () => Promise<T>): Promise<T> {
  try {
    return await move();
  } finally {
    if (key === undefined) unkeyed -= 1;
    else add(key, -1);
    wake();
  }
}

/** A merge into main: runs once no ACP turn runs on the repository; none starts until it ends. */
export async function heldMainMove<T>(gitDir: string | undefined, move: () => Promise<T>) {
  if (!gitDir) {
    unkeyed += 1;
    return claimed(undefined, move);
  }
  const key = await repoKey(gitDir);
  await when(
    () => !busy(key),
    () => add(key, 1),
  );
  return claimed(key, move);
}

/**
 * A save moving `ref` from `from` to `to`: told to every open turn on the repository (`lookup`
 * gives its common git folder, asked only while a turn is open) before it moves; none starts
 * meanwhile.
 */
export async function toldMainMove<T>(
  lookup: () => Promise<string>,
  [ref, from, to]: Moved,
  move: () => Promise<T>,
): Promise<T> {
  const gitDir = turns.size ? await lookup().catch(() => undefined) : undefined;
  if (!gitDir) {
    unkeyed += 1;
    return claimed(undefined, move);
  }
  const key = await repoKey(gitDir);
  add(key, 1);
  for (const turn of turns)
    if (turn.key !== key) continue;
    else {
      if (ref === MAIN_REF && turn.main === from) turn.main = to;
      if (turn.note) turn.note.studioMoved(ref, from, to);
      else turn.moved.push([ref, from, to]);
    }
  return claimed(key, move);
}

/**
 * Main's commit for authority reads while an ACP turn runs on the repository `folder` is in;
 * undefined otherwise.
 */
export function pinnedMain(folder: string): string | undefined {
  if (!turns.size) return undefined;
  const key = keyOf(folder);
  for (const turn of turns) if (turn.key === key && turn.main) return turn.main;
}

/** The check on `folder`'s repository could not finish: it grants nothing until a person looks. */
export const blockAuthority = (folder: string) => void blocked.add(keyOf(folder));
export const authorityBlocked = (folder: string) => blocked.size > 0 && blocked.has(keyOf(folder));

/**
 * The revision every studio authority read of main uses (agents file, levels, approval rules):
 * main as an open ACP turn on the product noted it, or as the studio last moved it; main by name
 * when no turn runs; none after an unfinished check.
 */
export const authorityRev = (root: string) =>
  authorityBlocked(root) ? undefined : (pinnedMain(root) ?? MAIN_REF);
