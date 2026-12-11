/**
 * Whether a call's inputs and content name a hidden path, or a path outside the root, anywhere.
 * The walk reads every string to a depth of 6 and up to 500 strings and words (past a limit, the
 * call is refused), and sorts it by its field:
 * - **file contents** (a diff's `oldText`/`newText`, text blocks, an edit's `content`,
 *   `old_string`, `new_string`, a cell's `new_source`) are never read: a README that mentions
 *   `.env` is normal work;
 * - **plain fields** the bridge knows hold no path (the kind, the title, a description…) are not
 *   read either;
 * - **a command** (`command`, `cmd`, `args`): each element, and each word of it (`words.ts`:
 *   split at white space, quotes and the shell's operators, and each token again without its
 *   quoting), is a path that may lie outside the root (`cmd /c`, `/usr/bin/env`,
 *   `cat /etc/hosts` go on to the studio's rules or card) but is refused when hidden, anywhere, or
 *   oddly spelled (a token read with backslash escapes may also look drive-relative);
 * - **every other string** (the path fields, locations, the diff's path, a search's `pattern`, a
 *   map's keys, every field the bridge doesn't know) is a path.
 * Each one goes through `checkPath` (`check.ts`), the only check: a relative one from the call's
 * own folder (`cwd`, `workdir`, `directory`, `dir`), which must pass first, or else the turn's.
 * Plain Node only.
 *
 * Limits: the bridge splits words but is no shell, so the agent can name a path only a shell builds;
 * it reaches the studio's rules and card as written, like a glob:
 * - `$()`, `${X}`, PowerShell's joins, cmd's `^`, `-Path:x`, `-f.secrets`, `-C.secrets`, `@id_rsa`.
 *
 * Nice to fix: a `url` field (`https://example.com/.env`) is read as a path and refused.
 */
import { checkPath, type PathCheck } from './check.ts';
import type { PathContext } from './paths.ts';
import { commandWords } from './words.ts';

const WALK_DEPTH = 6;
const WALK_STRINGS = 500;
/** The most folders of its own one call may name. */
const WALK_FOLDERS = 8;

const fold = (key: string) => key.toLowerCase().replace(/[-_\s]/g, '');
const keys = (list: string) => new Set(list.split(' ').map(fold));
/** File contents: never read as paths. */
const TEXT_KEYS = keys(
  'text oldText newText content new_string old_string new_str old_str new_source',
);
/** Fields the bridge knows hold no path. */
const PLAIN_KEYS = keys(
  'type kind title status toolCallId sessionId description query mode modeId mimeType data line limit offset timeout',
);
/** A command's fields: each word is a path. */
const WORD_KEYS = keys('command cmd args');
/** Fields whose values are paths (every other unknown field is read the same way). */
const PATH_KEYS = keys(
  'path paths file files filename file_path abs_path uri url dest destination target to from src source newPath oldPath cwd dir directory workdir pattern',
);
/** Maps keyed by path. */
const MAP_KEYS = keys('changes files');
/** Fields that name the call's own folder. */
const CWD_KEYS = keys('cwd workdir working_directory directory dir');

export interface CallValues {
  /** Every value read as a path that must lie inside the root. */
  paths: string[];
  /** A command's words: paths that may lie outside it. */
  words: string[];
  /** A command's tokens read with backslash escapes: may lie outside it, or look drive-relative. */
  escaped: string[];
  /** The call's own folders. */
  folders: string[];
}

/** Every path-bearing value in some values; null when a walk limit is reached. */
export function callValues(values: readonly unknown[]): CallValues | null {
  const found: CallValues = { paths: [], words: [], escaped: [], folders: [] };
  let count = 0;
  const take = (text: string, into = found.paths) => {
    count += 1;
    into.push(text);
    return count <= WALK_STRINGS;
  };
  const walk = (value: unknown, depth: number, key: string | null): boolean => {
    const kind = key === null ? null : fold(key);
    if (typeof value === 'string') {
      if (kind !== null && (TEXT_KEYS.has(kind) || PLAIN_KEYS.has(kind))) return true;
      if (kind !== null && CWD_KEYS.has(kind)) found.folders.push(value);
      if (kind === null || !WORD_KEYS.has(kind)) return take(value);
      const { words, escaped } = commandWords(value);
      return (
        words.every((word) => take(word, found.words)) &&
        escaped.every((word) => take(word, found.escaped))
      );
    }
    if (typeof value !== 'object' || value === null) return true;
    if (depth >= WALK_DEPTH) return false;
    if (Array.isArray(value)) return value.every((item) => walk(item, depth + 1, key));
    const isMap = kind !== null && MAP_KEYS.has(kind);
    return Object.entries(value).every(([name, item]) => {
      const folded = fold(name);
      const known = [TEXT_KEYS, PLAIN_KEYS, WORD_KEYS, PATH_KEYS].some((set) => set.has(folded));
      if ((isMap || !known) && !take(name)) return false;
      return walk(item, depth + 1, name);
    });
  };
  return values.every((value) => walk(value, 0, null)) ? found : null;
}

const OK: PathCheck = { result: 'ok', path: '' };

/** What passes: a path only `ok`; a command's word `outside` too; an escaped token `drive` too. */
const PATH = (checked: PathCheck) => checked.result === 'ok';
const WORD = (checked: PathCheck) => PATH(checked) || checked.result === 'outside';
const ESCAPED = (checked: PathCheck) =>
  WORD(checked) || (checked.result === 'refused' && checked.reason === 'drive');

/** The first value that doesn't pass, read from each base in turn; `ok` when none. */
function firstRefusal(
  values: readonly string[],
  bases: readonly string[],
  context: PathContext,
  passes: (checked: PathCheck) => boolean,
) {
  for (const value of values)
    for (const base of bases) {
      const checked = checkPath(value, { ...context, base });
      if (!passes(checked)) return checked;
    }
  return OK;
}

/**
 * How a call's paths check: `ok`, or the first that is hidden, outside the root (a command's word
 * excepted) or refused. The call's own folders, which must lie inside the root, are checked from
 * the turn's folder first; its other values join them.
 */
export function checkCall(values: readonly unknown[], context: PathContext): PathCheck {
  const found = callValues(values);
  if (found === null) return { result: 'refused', reason: 'limit' };
  const bases: string[] = [];
  for (const folder of found.folders) {
    const checked = checkPath(folder, { ...context, base: context.cwd });
    if (checked.result !== 'ok') return checked;
    bases.push(checked.path);
  }
  const distinct = [...new Set(bases)];
  if (distinct.length > WALK_FOLDERS) return { result: 'refused', reason: 'limit' };
  const from = distinct.length ? distinct : [context.cwd];
  for (const [values, passes] of [
    [found.paths, PATH],
    [found.words, WORD],
    [found.escaped, ESCAPED],
  ] as const) {
    const checked = firstRefusal(values, from, context, passes);
    if (checked.result !== 'ok') return checked;
  }
  return OK;
}
