/**
 * The one path check: every path-bearing value a request names goes through `checkPath`, which
 * says `ok`, `hidden`, `outside` or `refused` (with a reason). Its steps, in order:
 * 1. **Decode.** A `file:` link loses its scheme, query and fragment; then percent-encoding is
 *    undone segment by segment, to 4 rounds (past that, refused). Decoding never makes a path's
 *    structure: a segment that decodes to `.`, `..` or a separator is refused, while `%20` and
 *    other plain characters stay allowed. A NUL anywhere is refused.
 * 2. **Odd spellings, refused outright:** a device or UNC prefix (`\\?\`, `\\.\`, `//?/`,
 *    `\\server`, a `file:` link with a host) and a drive-relative path (`C:x`). A path rooted
 *    without a drive (`\Users\…`) is read on the root's drive.
 * 3. **Joined by text, then collapsed.** Either slash is a separator. A relative value joins the
 *    base (the call's own folder once it passed this check, else the turn's); `.` and `..`
 *    collapse by text, never through the file system.
 * 4. **Short names, on Windows only** (the one system that has them): an 8.3 segment (`~` and
 *    digits) anywhere in the collapsed path is refused, inside the root or outside it; only a
 *    prefix that is one of the root's own spellings is kept.
 * 5. **Outside:** a path that doesn't start with one of the root's known spellings (as given, its
 *    `realpath` and its native long path, each folded as below); `hidden` instead when any run
 *    of its segments matches a hidden pattern (`../.env`), so a caller that lets `outside` pass
 *    still refuses it.
 * 6. **Folded, segment by segment,** as the system reads names: NFC everywhere; where names ignore
 *    case (Windows and macOS), NFKC then lower case, with `ſ` as `s`; on Windows only, no NTFS
 *    stream suffix (`::$DATA`, `:name`) and no trailing dots or spaces. A segment that folds to
 *    nothing (`...`, `. ` or `:x` on Windows) is refused.
 * 7. **Matched:** the path from the root against every hidden pattern (folded the same way), at
 *    every segment it can start at, so a pattern with `/` matches that run of segments anywhere.
 * Links and junctions are not followed: that is the after-turn check's. Plain Node only.
 *
 * Limits: this check reads a value as text and can't know how the agent's tool will read it.
 * - On Windows a word like `HEAD~1` is refused as a short name; the agent can write `HEAD^`.
 * - A `file:` link's tab, CR or LF is kept here but dropped by URL parsers; the card shows it.
 * - A tool that strips `file://` by hand reads a link's `?…` or `#…` as a path; here it is cut.
 * - A real name with a literal `%xx` is read decoded: `.env.exampl%65` passes as `.env.example`.
 */
import { realpathSync } from 'node:fs';
import { isHidden } from '../../../agents/patterns.ts';

export type PathReason = 'encoding' | 'nul' | 'device' | 'drive' | 'short' | 'segment' | 'limit';

export type PathCheck =
  | {
      result: 'ok' /** The collapsed absolute path, with `/`, as given (not folded). */;
      path: string;
    }
  | { result: 'hidden' | 'outside' }
  | { result: 'refused'; reason: PathReason };

export interface CheckContext {
  /** The absolute folder a relative value joins. */
  base: string;
  root: string;
  hidden: readonly string[];
  /** Tests only: the system whose rules apply (case, Windows' folds). */
  platform?: NodeJS.Platform;
}

const DECODE_ROUNDS = 4;
/** A Windows 8.3 short name: up to 8 characters with `~<digits>`, an extension of up to 3. */
const SHORT_NAME = /^[^\s~]{0,7}~\d{1,7}(?:\.[^\s.]{0,3})?$/;
const SEPARATOR = /[\\/]/;

const refused = (reason: PathReason): PathCheck => ({ result: 'refused', reason });

/**
 * One segment with percent-encoding undone, to the bound; null past it, when it isn't UTF-8, or
 * when decoding made a separator or a `.` or `..` segment.
 */
function decodedSegment(segment: string): string | null {
  let text = segment;
  for (let round = 0; /%[0-9a-f]{2}/i.test(text); round += 1) {
    if (round === DECODE_ROUNDS) return null;
    try {
      text = text.replace(/(?:%[0-9a-f]{2})+/gi, (run) => decodeURIComponent(run));
    } catch {
      return null;
    }
  }
  if (text === segment) return text;
  return SEPARATOR.test(text) || text === '.' || text === '..' ? null : text;
}

/** A value decoded segment by segment, its separators kept as given; null when refused. */
function decoded(value: string): string | null {
  const pieces = value.split(/([\\/])/);
  for (let at = 0; at < pieces.length; at += 2) {
    const piece = decodedSegment(pieces[at] as string);
    if (piece === null) return null;
    pieces[at] = piece;
  }
  return pieces.join('');
}

/** A decoded `file:` link's path: a host stays as a UNC prefix; `///C:/x` and `/C:/x` lose slashes. */
function linkPath(rest: string): string {
  if (/^[\\/]{2}[^\\/]/.test(rest)) return rest;
  return rest.replace(/^[\\/]{2}(?=[\\/])/, '').replace(/^[\\/]([a-z]:)/i, '$1');
}

/** The value as a path: a link's scheme, query and fragment cut before decoding; null if refused. */
function plainPath(value: string): string | null {
  const link = /^file:/i.test(value);
  const text = decoded(link ? value.slice(5).replace(/[?#].*$/s, '') : value);
  return text !== null && link ? linkPath(text) : text;
}

interface Parsed {
  /** `c:` for a drive, `` for a POSIX root, null for a relative value. */
  head: string | null;
  parts: string[];
}

/** A path's head and segments by text, with either slash; a refusal for odd prefixes. */
function parse(text: string): Parsed | PathReason {
  const slashed = text.replaceAll('\\', '/');
  if (slashed.startsWith('//')) return 'device';
  const drive = /^([a-z]):/i.exec(slashed);
  if (drive) {
    if (slashed[2] !== '/') return 'drive';
    return { head: `${(drive[1] as string).toLowerCase()}:`, parts: slashed.slice(3).split('/') };
  }
  if (slashed.startsWith('/')) return { head: '', parts: slashed.slice(1).split('/') };
  return { head: null, parts: slashed.split('/') };
}

/** `.` and `..` collapsed by text; `..` at the root stays there, as on every system. */
function collapse(parts: readonly string[]): string[] {
  const kept: string[] = [];
  for (const part of parts)
    if (part === '..') kept.pop();
    else if (part !== '' && part !== '.') kept.push(part);
  return kept;
}

const caseless = (platform: NodeJS.Platform) => platform === 'win32' || platform === 'darwin';

/** Text as the system compares names: NFC; where case is ignored, NFKC lower case, `ſ` as `s`. */
function folded(text: string, platform: NodeJS.Platform): string {
  const nfc = text.normalize('NFC');
  return caseless(platform) ? nfc.normalize('NFKC').toLowerCase().replaceAll('ſ', 's') : nfc;
}

/** One segment as the system may read it; on Windows no stream suffix and no trailing dots or spaces. */
function fold(part: string, platform: NodeJS.Platform): string {
  const name = platform === 'win32' ? (part.split(':')[0] ?? '').replace(/[. ]+$/, '') : part;
  return folded(name, platform);
}

interface Spelling {
  head: string;
  parts: string[];
}
const spellingsKept = new Map<string, Spelling[]>();

/** The root's known spellings, folded: as given, its realpath and its native long path. */
function rootSpellings(root: string, platform: NodeJS.Platform): Spelling[] {
  const key = `${platform}\0${root}`;
  const known = spellingsKept.get(key);
  if (known) return known;
  const texts = [root];
  for (const real of [realpathSync, realpathSync.native])
    try {
      texts.push(real(root));
    } catch {
      /* A root that can't be read keeps its other spellings. */
    }
  const spellings: Spelling[] = [];
  for (const text of new Set(texts)) {
    const parsed = parse(text);
    if (typeof parsed === 'string' || parsed.head === null) continue;
    spellings.push({
      head: parsed.head,
      parts: collapse(parsed.parts).map((p) => fold(p, platform)),
    });
  }
  spellingsKept.set(key, spellings);
  return spellings;
}

/**
 * A hiding pattern made to match its run of segments wherever it starts, in one pass (a leading
 * `**` and slash); an exception (`!`) keeps its own anchor, so it never shows more than it says.
 */
function floating(pattern: string): string {
  if (pattern.startsWith('!')) return pattern;
  const body = pattern.replace(/^\//, '');
  const anchored = body.replace(/\/$/, '').includes('/') && !body.startsWith('**/');
  return anchored ? `**/${body}` : body;
}

/** Whether a value names a hidden path, lies outside the root, or is refused for its spelling. */
export function checkPath(value: string, context: CheckContext): PathCheck {
  const platform = context.platform ?? process.platform;
  const text = plainPath(value);
  if (text === null) return refused('encoding');
  if (text.includes('\0')) return refused('nul');
  const parsed = parse(text);
  if (typeof parsed === 'string') return refused(parsed);
  const hidden = context.hidden.map((pattern) => floating(folded(pattern, platform)));
  const matched = (parts: readonly string[]) =>
    parts.length > 0 && isHidden(hidden, parts.join('/'));
  const spellings = rootSpellings(context.root, platform);
  let head = parsed.head;
  let parts = parsed.parts;
  if (head === null) {
    const base = parse(context.base);
    if (typeof base === 'string' || base.head === null) return { result: 'outside' };
    head = base.head;
    parts = [...base.parts, ...parts];
  } else if (head === '') head = spellings[0]?.head ?? head;
  const kept = collapse(parts);
  const names = kept.map((part) => fold(part, platform));
  if (names.some((part) => part === '')) return refused('segment');
  const root = spellings.find(
    (spelling) => spelling.head === head && spelling.parts.every((part, at) => names[at] === part),
  );
  const rest = root ? names.slice(root.parts.length) : names;
  if (platform === 'win32' && rest.some((part) => SHORT_NAME.test(part))) return refused('short');
  if (matched(rest)) return { result: 'hidden' };
  if (!root) return { result: 'outside' };
  return { result: 'ok', path: `${head}/${kept.join('/')}` };
}
