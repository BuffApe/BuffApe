/**
 * A git part that writes the working tree (`git rm`, `git checkout --`, `git clean` and the rest)
 * reads its pathspecs the way git does: by default `*`, `?` and `[…]` also match `/`, so
 * `git rm 'prototype*C-001.json'` deletes `prototype/versions/C-001.json`. A pathspec that could
 * match the approval records' folder, or a path inside it, is refused; one named in a file
 * (`--pathspec-from-file`) is asked. Plain Node only: the hook runs it.
 *
 * Where the records may sit: at `B/prototype/versions` for B the folder the pattern is read in
 * (the shell's, after `git -C`), any folder above it, and the product's root when the hook knows
 * it; or where the pattern itself spells the `p` (`sub/p?ototype/*`). A star alone is not taken
 * to reach records nested below a folder the pattern names (`src/*.ts` runs). When that folder
 * can't be known (a `cd` earlier in the command, a pattern or variable in `-C`, `--work-tree` or
 * `--git-dir`), they may sit anywhere below the pattern's literal folders. Only the folder itself
 * and the `.json` files in it count (SUFFIX): `git checkout -- '*.ts'` runs.
 */
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { folderWrite } from './approval-folders.ts';
import { approvalWrite, GIT_TREE_WRITES } from './approval-writes.ts';
import { programName } from './command-parts.ts';
import { subcommandAt } from './git-words.ts';
import { headOf, magicOf, type Token, tokensOf } from './pathspec-globs.ts';

const TARGET = 'prototype/versions';
/** Every character outside the matcher's alphabet. */
const OTHER = '#';
const GLOB = /[*?[]/;
// Each subcommand's options that take the next word as their value (`stash -m msg`).
const VALUED: Record<string, RegExp> = {
  stash: /^(?:-m|--message)$/,
  clean: /^(?:-e|--exclude)$/,
  checkout: /^(?:-[bB]|--orphan)$/,
  switch: /^(?:-[cC]|--orphan)$/,
  restore: /^(?:-s|--source)$/,
};

type Step = (state: number, c: string, spelled: boolean) => number[];
/**
 * Inside the records' folder: INSIDE + k, the last k characters matching `.json`. The records
 * are the `.json` files in the folder and below it (`jsonFiles` in commands/prototype/prune.ts,
 * and a merge's `prototype/versions/C-xxx.json`): a change to their format changes SUFFIX.
 */
const SUFFIX = '.json';
const INSIDE = 1_000_000;
/** Just after `prototype/versions/`: the folder written with a trailing `/`. */
const FOLDER = 2_000_000;
const inside = (state: number, c: string) => {
  if (state === FOLDER) return inside(INSIDE, c);
  const k = state - INSIDE;
  if (k < SUFFIX.length && c === SUFFIX[k]) return [state + 1];
  return [INSIDE + (c === SUFFIX[0] ? 1 : 0)];
};

/**
 * `prototype/versions` as a folder of its own anywhere: -3 not started, -2 at a boundary the
 * pattern wrote, -1 at a boundary any character may start from, 0…18 matched, then inside. With
 * `free`, every boundary is the second kind.
 */
const nested =
  (free: boolean): Step =>
  (state, c, spelled) => {
    if (state >= INSIDE) return inside(state, c);
    if (state >= 0) {
      if (state === TARGET.length) return c === '/' ? [FOLDER] : [];
      return c === TARGET[state] ? [state + 1] : [];
    }
    const next = [c === '/' ? (free ? -1 : -2) : -3];
    if (c === TARGET[0] && (state === -1 || (state === -2 && spelled))) next.push(1);
    return next;
  };

/** Exactly the folder `target` (normalized), or a path in it, from the path's start. */
const exact =
  (target: string): Step =>
  (state, c) => {
    if (state >= INSIDE) return inside(state, c);
    if (state === target.length) return c === '/' ? [FOLDER] : [];
    return c === target[state] ? [state + 1] : [];
  };

const normal = (path: string) => path.toLowerCase().replace(/\\/g, '/');

/** The matcher's states after literal text and then the tokens. */
function walk(step: Step, start: Iterable<number>, text: string, tokens: Token[], extra = '') {
  const alphabet = [...new Set(`${TARGET}/${SUFFIX}${OTHER}${normal(text)}${extra}`)];
  const as = (c: string) => (alphabet.includes(c) ? c : OTHER);
  const advance = (from: Set<number>, test: (c: string) => boolean, spelled: boolean) => {
    const next = new Set<number>();
    for (const state of from)
      for (const c of alphabet) if (test(c)) for (const s of step(state, c, spelled)) next.add(s);
    return next;
  };
  let states = new Set(start);
  for (const c of normal(text)) states = advance(states, (x) => x === as(c), true);
  for (const token of tokens) {
    if (token.kind === 'lit') states = advance(states, (x) => x === as(token.ch), true);
    // Every other character could be in the set.
    else if (token.kind === 'set')
      states = advance(states, (x) => x === OTHER || token.test(x), true);
    else {
      const seen = new Set(states);
      let frontier = states;
      while (frontier.size) {
        const next = advance(frontier, (x) => token.slash || x !== '/', false);
        frontier = new Set([...next].filter((s) => !seen.has(s)));
        for (const s of frontier) seen.add(s);
      }
      states = seen;
    }
  }
  return states;
}
/** The folder itself (`end` matched, or with a trailing `/`), or a `.json` path inside it. */
const accepted = (states: Set<number>, end: number) =>
  states.has(INSIDE + SUFFIX.length) || states.has(end) || states.has(FOLDER);

const segments = (path: string) => path.split(/[\\/]+/).filter(Boolean);

/** Where a pattern is read from: the folder git reads it in, or nothing when unknown. */
interface Place {
  base?: string;
  cwd: string;
  root?: string;
}

/** One reading of a pattern's tokens against the records' folder. */
function tokensReach(tokens: Token[], top: boolean, place: Place): boolean {
  const { head, rest } = headOf(tokens);
  const { root, cwd, base } = place;
  if (!top && base === undefined) {
    // The folder is unknown: records anywhere below the literal folders (`..` could be anywhere).
    const prefix = segments(head).includes('..') ? '' : head;
    return accepted(walk(nested(true), [-1], prefix, rest), TARGET.length);
  }
  // The pattern's folder: `:/` and `:(top)` read from the root (any folder above, with none).
  const from = (top ? (root ?? base) : base) ?? cwd;
  if (root) {
    // The product's own records, `<root>/prototype/versions`, whatever folder the pattern names.
    const records = normal(`${root}/${TARGET}`).replace(/\/+/g, '/');
    const path = `${resolve(from, head)}/`;
    if (accepted(walk(exact(records), [0], path, rest, records), records.length)) return true;
  }
  const folders: string[] = [];
  for (let folder = from; ; folder = resolve(folder, '..')) {
    folders.push(folder);
    if (!top || root || resolve(folder, '..') === folder) break;
  }
  const step = nested(false);
  return folders.some((folder) => {
    // Records at B/prototype/versions for B the pattern's folder or one above it; below it, the
    // folders are written, and a match starts there only where the pattern spells the `p`.
    const own = segments(folder).map((segment) => segment.toLowerCase());
    const path = segments(resolve(folder, head));
    let common = 0;
    while (common < path.length && path[common]?.toLowerCase() === own[common]) common++;
    const states = walk(step, [-3], `/${path.slice(0, common).join('/')}/`, []);
    // The base's last boundary lets a match start there, whatever spells `p`.
    const start = [...states].map((s) => (s === -2 ? -1 : s));
    const written = path.slice(common).map((segment) => `${segment}/`);
    return accepted(walk(step, start, written.join(''), rest), TARGET.length);
  });
}

/** True when a pathspec word could match the records' folder or a path in it. */
export function pathspecReaches(word: string, place: Place): boolean {
  const read = magicOf(word);
  if (!read) return true;
  const { magic, pattern } = read;
  if (magic.exclude) return false;
  return [false, true].some((escaped) =>
    tokensReach(tokensOf(pattern, magic, escaped), magic.top, place),
  );
}

/**
 * A folder as the disk spells it, so the root and the shell's folder compare: links and Windows
 * short names (`ALPHAO~1`) resolved when it exists, Git Bash's `/c/…` read as `C:/…` on Windows.
 * Compared in any case after this.
 */
function realFolder(path: string): string {
  const text = process.platform === 'win32' ? path.replace(/^\/([a-zA-Z])(?:\/|$)/, '$1:/') : path;
  try {
    return realpathSync.native(resolve(text));
  } catch {
    return resolve(text);
  }
}

/** The folder a git part reads its pathspecs in, after `-C`; nothing when it can't be known. */
function baseOf(words: string[], at: number, sub: number, cwd: string, moved: boolean) {
  if (moved) return;
  // `GIT_DIR=x git …` and `GIT_WORK_TREE=x git …` move it too.
  if (words.slice(0, at).some((word) => /^GIT_(?:DIR|WORK_TREE)=/.test(word))) return;
  let base = resolve(cwd);
  for (let index = at + 1; index < sub; index++) {
    const word = words[index] as string;
    if (/^--(?:work-tree|git-dir)(?:=|$)/.test(word)) return;
    if (word === '-c') index++;
    else if (word === '-C') {
      const folder = words[++index] ?? '';
      if (/[*?[\]$`~{]/.test(folder)) return;
      base = resolve(base, folder);
    }
  }
  return base;
}

/** The pathspec words of a git part whose subcommand writes the working tree, and its folder. */
function pathspecWords(words: string[], cwd: string, moved: boolean) {
  // The first `git` word, as the push check finds it: a runner's value (`timeout 5`, `xargs -n 1`)
  // is no program.
  const at = words.findIndex((word) => programName(word) === 'git');
  if (at < 0) return;
  const sub = subcommandAt(words, at + 1);
  if (!sub || !GIT_TREE_WRITES.has(sub.name)) return;
  const specs: string[] = [];
  let dashes = false;
  for (let index = sub.at + 1; index < words.length; index++) {
    const word = words[index] as string;
    if (dashes) specs.push(word);
    else if (word === '--') dashes = true;
    else if (VALUED[sub.name]?.test(word)) index++;
    else if (!word.startsWith('-')) specs.push(word);
    else if (/^--pathspec-from-file(?:=|$)/.test(word)) return 'file';
  }
  return { specs, base: baseOf(words, at, sub.at, cwd, moved) };
}

/** What the records' limit knows of the turn: the product's root and a design turn. */
export interface RecordsTurn {
  root?: string;
  design: boolean;
  /** A `cd` (or `pushd`, `Set-Location`) ran earlier in the command. */
  moved: boolean;
}

/**
 * `deny` when a git tree write's pathspec could reach the approval records, `ask` when its
 * pathspecs are in a file; words without a glob or magic keep approval-writes.ts's reading.
 */
export function gitPathspecLimit(words: string[], cwd: string, turn: Omit<RecordsTurn, 'design'>) {
  const here = realFolder(cwd);
  const read = pathspecWords(words, here, turn.moved);
  if (read === 'file') return 'ask';
  if (!read) return;
  const base = read.base === undefined ? undefined : realFolder(read.base);
  const place = { base, cwd: here, root: turn.root ? realFolder(turn.root) : undefined };
  const specs = read.specs.filter((word) => GLOB.test(word) || word.startsWith(':'));
  return specs.some((word) => pathspecReaches(word, place)) ? 'deny' : undefined;
}

/** The approval records' limit for a part's words: refused, or asked for a pathspec file. */
export function recordsLimit(words: string[], cwd: string, turn: RecordsTurn) {
  const specs = gitPathspecLimit(words, cwd, turn);
  if (specs === 'deny' || approvalWrite(words, cwd) || (turn.design && folderWrite(words, cwd)))
    return { decision: 'deny', kind: 'approval' } as const;
  if (specs)
    return { decision: 'ask', kind: 'unsure', unsure: 'mention', mention: TARGET } as const;
}
