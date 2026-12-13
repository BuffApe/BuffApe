/**
 * The limits' read of shell patterns: a word with `*`, `?`, `[…]` or `{a,b}` names whatever files
 * the shell finds, so `cat .env.*` or `cat ~/.ss?/id_rsa` reaches a limit no word spells out. Each
 * such word's braces are expanded (bounded), each path segment becomes a pattern, and the pattern
 * is tried against every secret folder's name and production settings file's name; a match sends
 * the call to the card (limits.ts). A segment of wildcards only (`*`, `**`, `[a-z]?`) names every
 * file and tells nothing, so `dist/*` and `src/**` stay free. Plain Node only: the hook runs it.
 */

import { programAt } from './approval-writes.ts';
import { commandParts, partWords, type Reading } from './command-parts.ts';
import { SECRET_FOLDERS } from './secret-folders.ts';
import { sedPathWords } from './sed-scripts.ts';

/** The settings files the limits refuse (limits.ts), as names a pattern is tried against. */
const SETTINGS = ['.env.production', '.env.prod', '.env.staging'].flatMap((name) => [
  name,
  `${name}.local`,
]);
const NAMES = [...SETTINGS, ...SECRET_FOLDERS];
const SETTINGS_NAME = /^\.env\.(?:production|prod|staging)(?:\.[\w.-]*)?$/i;
/** The most words one word's braces may expand to, and how deep braces may nest. */
const EXPANSIONS = 256;
const NESTING = 16;

type Seq = (string | Seq[])[];
class Over extends Error {}

/** Each `{` and `}` matched by nesting; an unmatched one is a plain character. */
function bracePairs(word: string): Map<number, number> {
  const pairs = new Map<number, number>();
  const open: number[] = [];
  for (let index = 0; index < word.length; index++) {
    if (word[index] === '{') open.push(index);
    else if (word[index] === '}' && open.length) pairs.set(open.pop() as number, index);
  }
  return pairs;
}

/** `word[from, to)` as literal pieces and brace groups (`{a,b}`, split at its own commas). */
function sequence(word: string, from: number, to: number, pairs: Map<number, number>, depth = 0) {
  if (depth > NESTING) throw new Over();
  const seq: Seq = [];
  let text = '';
  for (let index = from; index < to; index++) {
    const close = word[index] === '{' ? pairs.get(index) : undefined;
    const commas = close === undefined ? [] : topCommas(word, index + 1, close, pairs);
    if (close === undefined || !commas.length) {
      text += word[index];
      continue;
    }
    if (text) seq.push(text);
    text = '';
    const bounds = [index, ...commas, close];
    seq.push(
      bounds
        .slice(1)
        .map((end, at) => sequence(word, (bounds[at] as number) + 1, end, pairs, depth + 1)),
    );
    index = close;
  }
  if (text) seq.push(text);
  return seq;
}

function topCommas(word: string, from: number, to: number, pairs: Map<number, number>): number[] {
  const commas: number[] = [];
  for (let index = from; index < to; index++) {
    const close = word[index] === '{' ? pairs.get(index) : undefined;
    if (close !== undefined && close < to) index = close;
    else if (word[index] === ',') commas.push(index);
  }
  return commas;
}

/** How many words a sequence expands to, stopping counting past the cap. */
const count = (seq: Seq): number =>
  seq.reduce<number>(
    (total, part) =>
      typeof part === 'string'
        ? total
        : Math.min(EXPANSIONS + 1, total * part.reduce((sum, alt) => sum + count(alt), 0)),
    1,
  );

const expand = (seq: Seq): string[] =>
  seq.reduce<string[]>(
    (words, part) =>
      typeof part === 'string'
        ? words.map((word) => word + part)
        : words.flatMap((word) => part.flatMap(expand).map((alt) => word + alt)),
    [''],
  );

/** A bracket class from `[` at `from`: its regular expression and where it ends, or nothing. */
function bracketClass(text: string, from: number): { source: string; end: number } | undefined {
  let index = from + 1;
  const negated = text[index] === '!' || text[index] === '^';
  if (negated) index++;
  const start = index;
  if (text[index] === ']') index++;
  let named = false;
  while (index < text.length && text[index] !== ']') {
    const end = text.startsWith('[:', index) ? text.indexOf(':]', index + 2) : -1;
    if (end >= 0) named = true;
    index = end >= 0 ? end + 2 : index + 1;
  }
  if (index >= text.length) return;
  // A named class (`[[:alpha:]]`) is read as any character: wider, never narrower.
  const body = text.slice(start, index).replace(/[\\[\]^]/g, '\\$&');
  return { source: named ? '.' : `[${negated ? '^' : ''}${body}]`, end: index };
}

/** A segment as a regular expression when it holds a wildcard and at least one plain character. */
function segmentPattern(segment: string): RegExp | undefined {
  let source = '';
  let plain = false;
  let wild = false;
  for (let index = 0; index < segment.length; index++) {
    const char = segment[index] as string;
    const found = char === '[' ? bracketClass(segment, index) : undefined;
    if (char === '*' || char === '?') {
      wild = true;
      source += char === '*' ? '.*' : '.';
    } else if (found) {
      wild = true;
      source += found.source;
      index = found.end;
    } else {
      plain = true;
      source += char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  if (!wild || !plain) return;
  try {
    return new RegExp(`^${source}$`, 'i');
  } catch {
    return;
  }
}

/** The limit name one expanded word's path segments could reach. */
function wordReach(word: string, braced: boolean): string | undefined {
  for (const segment of word.split(/[\\/]+/)) {
    const pattern = segmentPattern(segment);
    if (pattern) {
      const name = NAMES.find((candidate) => pattern.test(candidate));
      if (name) return name;
    } else if (braced) {
      // `.env.{production,x}` spells a limit out only once its braces are expanded.
      if (SETTINGS_NAME.test(segment)) return segment.toLowerCase();
      if (SECRET_FOLDERS.has(segment.toLowerCase())) return segment.toLowerCase();
    }
  }
}

const GLOB = /[*?[]|\{[^}]*,/;
const words = (text: string) => text.split(/[\s;|&()<>=`"']+/).filter((word) => GLOB.test(word));

/**
 * The secret folder or settings file a pattern in the command could reach (`.ssh`,
 * `.env.production`); nothing when none does. Its work counts in the reading's steps; past the
 * cap, or a word whose braces expand too far, it marks the reading `budget` and names nothing.
 */
export function patternReach(command: string, reading: Reading, cap: number): string | undefined {
  const joined = command.replace(/[\\`^]\r?\n/g, '');
  const plain = joined.replace(/['"`^]/g, '');
  for (const word of new Set([...words(joined), ...words(plain)])) {
    try {
      const pairs = bracePairs(word);
      const seq = sequence(word, 0, word.length, pairs);
      if (count(seq) > EXPANSIONS) throw new Over();
      const braced = seq.some((part) => typeof part !== 'string');
      for (const each of braced ? expand(seq) : [word]) {
        reading.steps += each.length;
        if (reading.steps > cap) throw new Over();
        const name = wordReach(each, braced);
        if (name) return name;
      }
    } catch (error) {
      if (!(error instanceof Over)) throw error;
      reading.unsure = 'budget';
      return;
    }
  }
}

/**
 * A Bash command as the pattern reading takes it: in each `sed` part, a script's quoted glob
 * characters made plain, as the approval limits read them (sed-scripts.ts). A script is no path,
 * so a quoted `s/^\s*` script that trims spaces reaches no `secrets` folder.
 */
export function sedScriptsPlain(command: string): string {
  let text = command;
  for (const part of commandParts(command, 'bash')) {
    const words = partWords(part);
    const read = sedPathWords(part, words, programAt(words));
    if (read !== words && text.includes(part)) text = text.replace(part, () => read.join(' '));
  }
  return text;
}
