/**
 * The agent's private channel to the studio: lines of its own top-level reply, each
 * `<marker>: turn=<launch id> <words>`. Only the turn the studio started for a chat knows its launch
 * id, so no text from outside the turn (a tool's output, a sub-agent, a file) can write on it.
 */
import { timingSafeEqual } from 'node:crypto';

export const PLACEHOLDER = '<launch-id>';
export type Marker = 'ape-ask' | 'ape-for-you';
/** A line's context follows two slashes with a space on each side, which a link never has. */
export const CONTEXT_SPLIT = ' // ';
const CONTEXT_AT = /(?:^|\s)\/\/(?:\s|$)/;

/** A line's words before the context, and the context after it (empty without one). */
export function splitContext(words: string): [before: string, context: string | undefined] {
  const cut = CONTEXT_AT.exec(words);
  if (!cut) return [words.trim(), undefined];
  return [words.slice(0, cut.index).trim(), words.slice(cut.index + cut[0].length).trim()];
}

/** The words of each valid line of this launch, in order: control characters dropped, trimmed. */
export function ownLines(
  text: string,
  marker: Marker,
  launchId: string,
  longest: number,
): string[] {
  if (!/^ape-[a-f0-9]{32}$/.test(launchId)) return [];
  const line = new RegExp(`^[ \\t]*(?:>[ \\t]*)*${marker}: turn=(ape-[a-f0-9]{32}) (.+)$`);
  const found: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (raw.length > longest) continue;
    const match = line.exec(raw);
    if (!match || !timingSafeEqual(Buffer.from(match[1] as string), Buffer.from(launchId)))
      continue;
    const words = (match[2] as string).replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
    if (words && !words.includes(PLACEHOLDER)) found.push(words);
  }
  return found;
}

/** The panel shows each line as plain words: after launch ids are scrubbed, its marker goes too. */
export function plainLines(text: string, marker: Marker, plain: (words: string) => string): string {
  if (!text.includes(`${marker}: `)) return text;
  const scrubbed = new RegExp(
    `^([ \\t]*(?:>[ \\t]*)*)${marker}: (?:launchid|turn=\\S+) (.+)$`,
    'gm',
  );
  return text.replace(scrubbed, (_, lead: string, words: string) => `${lead}${plain(words)}`);
}
