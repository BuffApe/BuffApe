// "Keep without that line": only for a file whose every finding is a single-line secret. A file
// with a key block (any BEGIN or END marker, a private key rule's match) can only be left out:
// nothing is cut from it. The cut drops exactly the flagged lines in one linear pass, then the copy
// is scanned again; if anything is still flagged, there is no safe copy and the file stays out.
import { secretHits } from '../check-secrets.ts';

/** Any key-block marker, in any case or spacing: such a file is never cut, only left out. */
// Three dashes, not a run of them: a repeated run before something that can fail backtracks.
const MARKER = /---\s*(BEGIN|END)\b/i;
const BLOCK_RULE = 'private key block';

/** Whether a copy without the flagged lines may be offered: every finding is a single line. */
export function cuttableText(text: string, hits: readonly { rule: string }[]): boolean {
  return !hits.some(({ rule }) => rule === BLOCK_RULE) && !MARKER.test(text);
}

/** The text without its flagged lines, or undefined when no safe copy can be made. */
export function cutLines(
  text: string,
  hits: readonly { line: number; rule: string }[],
  allowed: readonly string[],
): string | undefined {
  if (!cuttableText(text, hits)) return undefined;
  const flagged = new Set(hits.map(({ line }) => line));
  const copy = text
    .split('\n')
    .filter((_, at) => !flagged.has(at + 1))
    .join('\n');
  return secretHits(copy, allowed).length ? undefined : copy;
}
