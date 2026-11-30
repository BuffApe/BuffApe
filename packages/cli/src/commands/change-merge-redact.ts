// The one redaction of a refused merge's output: its tail (shown) and its whole log (kept).
import { t } from './change-merge.en.ts';
import { diagnosticText } from './ui/chat/detail.ts';
import { normalizeSnapshotRaw } from './ui/snapshot-normalize.ts';
import { decodeEscapes, type SnapshotRedact } from './ui/snapshot-redaction.ts';

const LINES = 30;
const BYTES = 4096;
const LINE = 300;
/** Enough for 30 lines and 4 KB, and bounds the work of every pattern: applied before AND after normalizing. */
const READ = 8 * 1024;

/**
 * A log keeps at most this many characters, the end of the output. This and LOG_LINE bound the
 * time of its redaction, which runs on the studio's event loop: the patterns are quadratic in the
 * length of an unbroken run, so the worst input stays under a second.
 */
export const LOG_CHARS = 256_000;
/** Read before the log's start and dropped after redaction: a value the cut split is in there. */
export const LOG_MARGIN = 64 * 1024;
/** A longer line is not kept in a log. */
export const LOG_LINE = 2000;

/** At most `max` characters by code points (never half an emoji), then an ellipsis. */
export const cut = (line: string, max: number) => {
  const chars = [...line];
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : line;
};

/** Past this size or depth a JSON text is shown as text: re-rendering it would cost more than it is worth. */
const JSON_BYTES = 4096;
const JSON_DEPTH = 32;
const deep = (text: string) => {
  let depth = 0;
  let max = 0;
  for (const char of text) {
    if (char === '[' || char === '{') max = Math.max(max, ++depth);
    else if (char === ']' || char === '}') depth--;
  }
  return max > JSON_DEPTH;
};

/** JSON escapes (unicode, slash) spell a value another way: a small JSON text is parsed and written back plainly. */
function unescaped(text: string): string {
  const plain = (part: string) => {
    if (part.length > JSON_BYTES || !/^\s*[[{]/.test(part) || deep(part)) return part;
    try {
      const out = JSON.stringify(JSON.parse(part));
      return out.length > 2 * part.length ? part : out;
    } catch {
      return part;
    }
  };
  const whole = plain(text);
  return whole === text ? text.split('\n').map(plain).join('\n') : whole;
}
/** At most READ characters from the end, starting on a line boundary when the cut falls mid-line. */
export function fit(text: string): string {
  if (text.length <= READ) return text;
  const end = text.slice(-READ);
  return text[text.length - READ - 1] === '\n'
    ? end
    : end.slice(end.indexOf('\n') + 1 || end.length);
}

/**
 * The secrets the redactor knows, also where the text spells one with a JSON escape (`\uXXXX`,
 * `\/`) outside JSON. The escapes are decoded before anything is replaced, so a value that holds
 * another is still whole; the decoded text is kept only when it showed a value, else the text stays
 * as written.
 */
function known(text: string, redact: SnapshotRedact): string {
  const plain = decodeEscapes(text);
  if (plain === text) return redact(text);
  const decoded = normalizeSnapshotRaw(plain);
  const safe = redact(decoded);
  return safe === decoded ? redact(text) : safe;
}

/**
 * Then the repository's free-text scrubber, for the secrets no setting names: keys, tokens, JWTs,
 * and URL credentials. diagnosticText decodes unicode escapes when a launch id is present, which
 * can spell a hidden value plainly after the pass above: the hidden values are replaced once more,
 * as the last transform.
 */
const scrubbed = (text: string, redact: SnapshotRedact) =>
  redact(
    diagnosticText(text).replace(
      /(?<![a-z0-9+.-])([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi,
      '$1[redacted]@',
    ),
  );

/**
 * The end of a check's output through the tail's whole redaction: the secrets the redactor knows
 * and then the ones that only look like secrets (see above). Only the end of the text is read (a
 * 1 MB output costs the same as a small one). Nothing when the end is one line too long to show;
 * it throws when the redaction fails. Whatever is shown of a check's output comes from this.
 */
export function redactedEnd(text: string, redact: SnapshotRedact): string | undefined {
  const end = text.length > READ ? text.slice(-READ) : text;
  // A cut in the middle of a line leaves a partial first line (and maybe part of a secret): drop it.
  const midLine = end !== text && text[text.length - READ - 1] !== '\n';
  const body = midLine ? end.slice(end.indexOf('\n') + 1 || end.length) : end;
  // One huge line cut at its start leaves nothing safe to show.
  if (midLine && !body.trim()) return;
  // Normalizing can make the text longer (NFKC spells one character as up to four): cut it back
  // to the same bound on a line boundary, so no pattern below ever sees more than READ.
  const normalized = normalizeSnapshotRaw(unescaped(body));
  const fitted = fit(normalized);
  if (normalized.trim() && !fitted.trim()) return;
  return scrubbed(known(fitted, redact), redact);
}

/**
 * The last lines of a check's output, safe to show: `redactedEnd`, with control and format
 * characters and ANSI escapes gone (it normalizes), at most 30 lines of 300 characters and 4 KB.
 * When the end of the output is one line too long to show, or the redaction fails, a fixed
 * sentence says so: an empty tail never stands for "redacted".
 */
export function boundedTail(text: unknown, redact: SnapshotRedact): string {
  if (typeof text !== 'string' || !text) return '';
  try {
    const safe = redactedEnd(text, redact);
    if (safe === undefined) return t('change.merge.tailLong');
    let tail = safe
      .split('\n')
      .map((line) => line.trimEnd())
      .filter(Boolean)
      .slice(-LINES)
      .map((line) => cut(line, LINE))
      .join('\n');
    // By code points, so the cut never starts inside an emoji.
    for (let chars = [...tail]; Buffer.byteLength(tail) > BYTES; tail = chars.join(''))
      chars = chars.slice(Math.ceil(chars.length / 10));
    return tail;
  } catch {
    return t('change.merge.tailWithheld');
  }
}

/** The end of `text` from the first line that starts at or after `from`; nothing when none does. */
const fromLine = (text: string, from: number) => {
  const at = text.indexOf('\n', Math.max(0, from - 1));
  return at === -1 ? '' : text.slice(at + 1);
};

/**
 * A whole output, safe to keep: the tail's redaction over all of it, never skipped for its size.
 * It holds at most LOG_CHARS from the end and says so when the start is gone; the cut to that size
 * comes after the redaction, so it never splits a value that was still to be replaced. A line over
 * LOG_LINE characters (after the known values are replaced) is not kept. It throws when the output
 * cannot be redacted.
 */
export function redactedLog(text: string, redact: SnapshotRedact): string {
  const read = LOG_CHARS + LOG_MARGIN;
  const normalized = normalizeSnapshotRaw(unescaped(text.slice(-read)));
  // Normalizing can make the text longer: the same bound again.
  const longer = text.length > read || normalized.length > read;
  const lines = known(normalized.slice(-read), redact)
    .split('\n')
    .map((line) => (line.length > LOG_LINE ? t('change.merge.logLongLine') : line));
  let safe = scrubbed(lines.join('\n'), redact);
  if (longer) safe = fromLine(safe, LOG_MARGIN);
  const over = safe.length > LOG_CHARS;
  if (over) safe = fromLine(safe, safe.length - LOG_CHARS);
  return longer || over ? `${t('change.merge.logCut')}\n${safe}` : safe;
}
