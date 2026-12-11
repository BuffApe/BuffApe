/**
 * What the after-turn check (turn-check.ts) watches: the guarded files, the studio's own records it
 * leaves alone, and each kind of work's write scope. Paths are relative, with `/`.
 */
import type { Chat } from '@buffcore/contracts/workbench';
import {
  APPROVAL_PATH,
  CHAT_PATH,
  COMMAND_PATHS,
  COMMENT_PATH,
  holdFiles,
  inTree,
  LEVEL_PATHS,
  turnWriteDenials,
} from './permissions.ts';

export type Work = Chat['work'];

/** Agent settings folders a product may carry besides `.claude` and `.codex`. */
export const AGENT_FOLDERS = ['.agents/**', '.gemini/**', '.cursor/**', '.kiro/**', '.opencode/**'];

/** Guarded everywhere: the approval records, the level files and the hold files. */
const ALWAYS = [`${APPROVAL_PATH}/**`, ...LEVEL_PATHS, ...holdFiles].map(segments);
/**
 * Hooks, CI and agent settings: guarded in the main checkout and in every turn's worktree except a
 * coding, tests or fixes worktree, whose file tools may edit them (`claudeDenied` keeps
 * `COMMAND_FILES` only for work outside the change tree).
 */
const SETTINGS = [...COMMAND_PATHS, ...AGENT_FOLDERS].map(segments);

export interface Guard {
  /** A guarded file. */
  path: (path: string) => boolean;
  /** A link here is watched as a guarded path: it could stand in for one (`prototype`, `plan`). */
  link: (path: string) => boolean;
}

function guardOf(rules: string[][]): Guard {
  const above = rules.flatMap((rule) =>
    rule.slice(0, -1).map((_, index) => rule.slice(0, index + 1)),
  );
  const path = (path: string) => holds(path, rules);
  return { path, link: (link) => path(link) || holds(link, above, true) };
}

const EVERYWHERE = guardOf([...ALWAYS, ...SETTINGS]);
const CHANGE_TREE = guardOf(ALWAYS);

/** What is guarded in a place: `ownTree` is the turn's own worktree, apart from main. */
export const guardFor = (work: Work, ownTree: boolean): Guard =>
  ownTree && inTree(work) ? CHANGE_TREE : EVERYWHERE;

/** The studio writes these during the turn. */
const STUDIO = [CHAT_PATH, COMMENT_PATH].map(segments);

function segments(rule: string): string[] {
  return rule
    .replace(/\/\*\*$/, '')
    .toLowerCase()
    .split('/');
}

/** The rule's segments appear in the path in a row, anywhere: `**\/rule` or `**\/rule/**`. */
function holds(path: string, rules: string[][], atEnd = false): boolean {
  const parts = path.toLowerCase().split('/');
  return rules.some((rule) =>
    parts.some(
      (_, at) =>
        (!atEnd || at + rule.length === parts.length) &&
        rule.every((segment, index) => parts[at + index] === segment),
    ),
  );
}

/** The chats and comments, below the folder's own `.ape`. */
export const studioRecord = (path: string) => STUDIO.some((rule) => under(path, rule.join('/')));

export const under = (path: string, folder: string) => {
  const lower = path.toLowerCase();
  return lower === folder || lower.startsWith(`${folder}/`);
};

export type Scope = (path: string) => boolean;
const only =
  (folders: string[]): Scope =>
  (path) =>
    folders.some((folder) => under(path, folder));
const allBut =
  (folders: string[]): Scope =>
  (path) =>
    !folders.some((folder) => under(path, folder));

/**
 * Where each kind of work may write in its own folder; the guarded files are never in scope.
 * - planning, loop: `plan/` only (permissions.ts `claudeRules` gives `Edit(plan/**)` alone,
 *   `isPlanning`; Autopilot's `open` planning is not told apart here).
 * - coding, tests, fixes: the whole change worktree (`inTree`; `turnWriteDenials` keeps it
 *   writable).
 * - design, validation: all but `turnWriteDenials` (the approval records and `.ape/worktrees`),
 *   as `claudeDenied` allows them; limits.ts adds no file scope.
 */
export const SCOPES: Record<Work, Scope> = {
  planning: only(['plan']),
  loop: only(['plan']),
  coding: allBut(turnWriteDenials('coding')),
  tests: allBut(turnWriteDenials('tests')),
  fixes: allBut(turnWriteDenials('fixes')),
  design: allBut(turnWriteDenials('design')),
  validation: allBut(turnWriteDenials('validation')),
};

/** Nothing is in scope: the main checkout while the turn runs in its own worktree. */
export const NO_SCOPE: Scope = () => false;

/** Thrown when a place cannot be written safely: nothing more is written there. */
export class Refused extends Error {
  readonly paths: string[];
  constructor(paths: string[]) {
    super('refused');
    this.paths = paths;
  }
}

/**
 * A path git gave that could lead outside the place, or into git's own folder: absolute, with a
 * drive letter or a backslash, or with an empty, `.`, `..` or `.git` segment (a folder git names
 * may end in `/`).
 */
export const badPath = (path: string) =>
  path.startsWith('/') ||
  /^[a-z]:/i.test(path) ||
  path.includes('\\') ||
  path
    .replace(/\/$/, '')
    .split('/')
    .some((part) => ['', '.', '..', '.git'].includes(part.toLowerCase()));

/** Refuses the place when git named any bad path. */
export function refuseBad(paths: Iterable<string>): void {
  const bad = [...paths].filter(badPath);
  if (bad.length) throw new Refused(bad);
}
