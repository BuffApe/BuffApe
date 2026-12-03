// The brief's reader: plan/brief.md's sections as plain answers, each section's short form (its
// `> Summary:` lines) and its whole Markdown for reading. Text only, no file access, so the studio's
// scenes read a drawn brief with the same rules.
import type { PlanFacts } from '@buffcore/contracts/workbench';

export const withoutComments = (text: string) => text.replace(/<!--[\s\S]*?(?:-->|$)/g, '');

// The base readers' grammar, shared by bounded plan previews as well as Brief and Roadmap.
export const answer = (text: string) =>
  text
    // Without a closing > the tag alternative cannot match. Keep the original code grammar.
    .replace(
      text.includes('>') ? /`+([^`]*)`+|<[^>]*>/g : /`+([^`]*)`+/g,
      (_match, code: string | undefined) => code ?? '',
    )
    .replace(/^\s*(?:[-*+]|\d+[.)])\s*$/gm, '')
    .trim();
export const plain = (text: string) => {
  const words = answer(text);
  // The original link expression cannot match without ](. This guard changes no output.
  return (
    words.includes('](') ? words.replace(/!?\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1') : words
  ).replace(/\*\*|__|`/g, '');
};

/** A newline wraps a paragraph or list item; only a new marker starts another item. */
export function briefSection(text: string, words: (text: string) => string = plain): string {
  const lines: string[] = [];
  for (const raw of words(text).split(/\r?\n/)) {
    const line = raw.trim();
    const marker = /^(?:[-*+]|\d+[.)])\s+/;
    if (marker.test(line)) lines.push(line.replace(marker, '- '));
    else if (line && lines.at(-1)) lines[lines.length - 1] += ` ${line}`;
    else lines.push(line);
  }
  return lines.join('\n').trim();
}

/** Section spelling, fences and closing hashes follow the original Brief reader. */
export function planSections(text: string) {
  return text
    .split(/^##\s+/m)
    .slice(1)
    .map((part) => {
      const [heading = '', ...body] = part.split(/\r?\n/);
      return { heading: heading.trim(), body: body.join('\n') };
    });
}

/**
 * A section's short form: `> Summary: one line`, as many as the section needs (one per role). Also
 * `> Resumen:`, and the word in bold.
 */
const SUMMARY = /^\s*>\s*(?:\*\*|__)?(?:summary|resumen)(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*(.*)$/i;

/**
 * The template's prompts, in their own form: a line (or a list item) that is all `<Words...>`, the
 * first a capital, wrapping onto the next lines with no blank line between, and never holding an
 * address (`://`, `@`) or another `<` or `>`. Nothing else is taken for a tag: `age < 18`,
 * `<https://...>` and `<help@...>` are the person's words, and the studio shows them as text.
 */
const PROMPT =
  /^[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)?<(?=[A-Z])(?![^>]*:\/\/)[^<>@\n]*(?:\n[ \t]*[^<>@\s][^<>@\n]*)*>[ \t]*$/gm;

/** The brief's words: the base grammar, without reading `<` and `>` as tags. */
const briefWords = (text: string) =>
  text
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/!?\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/\*\*|__/g, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s*$/gm, '')
    .trim();

/**
 * One section: its summary lines (template prompts and Markdown removed), and the rest as written,
 * without the template's `<prompts>`, for reading.
 */
function briefPart(heading: string, body: string) {
  const lines = body.split(/\r?\n/);
  const summary = lines.flatMap((line) => {
    const words = plain(SUMMARY.exec(line)?.[1] ?? '');
    return words ? [words] : [];
  });
  const rest = lines
    .filter((line) => !SUMMARY.test(line))
    .join('\n')
    .replace(PROMPT, '');
  const text = rest.replace(/\n{3,}/g, '\n\n').trim();
  return { part: { heading, summary, text }, rest };
}

/** Section headings stay as written; the template's prompts are not answers. */
export function parseBrief(text: string | null): PlanFacts['brief'] {
  if (text === null) return null;
  const sections: Record<string, string> = {};
  const parts: NonNullable<NonNullable<PlanFacts['brief']>['parts']> = [];
  for (const { heading, body } of planSections(withoutComments(text))) {
    const { part, rest } = briefPart(heading, body);
    // A section with only its summary is answered: the summary is its words.
    sections[heading] = briefSection(rest, briefWords) || part.summary.join('\n');
    if (part.text || part.summary.length) parts.push(part);
  }
  const kindPart = parts.find((part) => /b2b|b2c|kind/i.test(part.heading));
  const kindWords = kindPart ? `${kindPart.summary.join('\n')}\n${kindPart.text}` : '';
  const kind = /\bb2([bc])\b/i.exec(kindWords)?.[1]?.toLowerCase();
  return { sections, parts, ...(kind ? { kind: kind === 'b' ? 'b2b' : 'b2c' } : {}) };
}
