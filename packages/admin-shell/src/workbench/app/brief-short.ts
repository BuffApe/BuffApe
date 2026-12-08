// The brief, short first: what the Brief page shows of plan/brief.md. Each section's `> Summary:`
// lines when the agent wrote them, else its first sentence (or its items, for a list); a section
// the brief does not have stays empty, so the page leaves it out.
import type { PlanFacts } from '@buffcore/contracts/workbench';
import type { BriefDoc, BriefPart, BriefShort } from '../studio/loop/types.ts';
import { questionLines } from './questions.ts';

type Facts = NonNullable<PlanFacts['brief']>;

/** The headings each short section is read from, as the template names them. */
const HEADINGS: Record<BriefShort | 'questions', (heading: string) => boolean> = {
  what: (h) => h === 'the idea',
  who: (h) => h === 'who it is for',
  kind: (h) => /b2b|b2c|kind/.test(h),
  earns: (h) => h === 'how it earns',
  must: (h) => h === 'must do',
  later: (h) => h === 'later' || h === 'not this time',
  questions: (h) => h === 'open questions' || h === 'preguntas abiertas',
};

const MARKER = /^\s*(?:[-*+]|\d+[.)])\s+/;

/** A section's lines, list markers removed. */
export const lines = (text: string) =>
  text
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s*>\s?/, '')
        .replace(MARKER, '')
        .trim(),
    )
    .filter(Boolean);

/** A section's items: its list items when it has any, else its lines. */
export function items(text: string): string[] {
  const listed = text.split('\n').filter((line) => MARKER.test(line));
  return listed.length ? lines(listed.join('\n')) : lines(text);
}

/** The first list's items (who it is for lists people first, then what they use), else lines. */
function firstList(text: string): string[] {
  const all = text.split('\n');
  const start = all.findIndex((line) => MARKER.test(line));
  if (start < 0) return lines(text);
  const end = all.findIndex((line, i) => i > start && !MARKER.test(line));
  return lines(all.slice(start, end < 0 ? undefined : end).join('\n'));
}

/** The first sentence of a section's first line; the whole line when it has no full stop. */
export function firstSentence(text: string): string {
  const line = lines(text)[0] ?? '';
  return /^.*?[.!?]['"”’)]*(?=\s|$)/.exec(line)?.[0] ?? line;
}

const whereOf = (words: string): 'app' | 'console' | undefined =>
  /console|consola|admin/i.test(words) ? 'console' : /\bapp\b/i.test(words) ? 'app' : undefined;

/** A Who summary line: `Role (app|console): what we know`, the place and the note optional. */
export function whoRow(line: string): BriefDoc['who'][number] {
  const match = /^(.+?)(?:\s*\(([^)]*)\))?\s*:\s+(.+)$/.exec(line);
  const placed = match ? undefined : /^(.+?)\s*\(([^)]*)\)$/.exec(line);
  const named = (match?.[1] ?? placed?.[1] ?? line).trim();
  const bracket = match?.[2] ?? placed?.[2] ?? '';
  const where = whereOf(bracket);
  // Words in brackets that name no place stay with the role (`Volunteers (18+)`).
  const role = bracket && !where ? `${named} (${bracket})` : named;
  const said = match?.[3]?.trim();
  const note = said && capital(said);
  return { role, ...(where ? { where } : {}), ...(note ? { note } : {}) };
}

/**
 * A person's words with their first letter capital, in the page's language: Turkish `i` becomes
 * `İ`, never `I`.
 */
const capital = (text: string) =>
  text.charAt(0).toLocaleUpperCase(globalThis.document?.documentElement.lang || undefined) +
  text.slice(1);

/** The kind section's line, without the B2B or B2C the chip already says. */
function kindLine(line: string): string | undefined {
  const rest = line.replace(/^b2[bc]\b[\s:.,;–—-]*/i, '');
  return rest ? capital(rest) : undefined;
}

/** The short form and the whole text of plan/brief.md, as the Brief page reads them. */
export function briefShort(facts: Facts | null | undefined): BriefDoc {
  const entries = Object.entries(facts?.sections ?? {});
  const parts = facts?.parts ?? [];
  const find = (key: keyof typeof HEADINGS) =>
    entries.find(([heading]) => HEADINGS[key](heading.toLowerCase()));
  const text = (key: keyof typeof HEADINGS) => find(key)?.[1] ?? '';
  const part = (key: keyof typeof HEADINGS) => {
    const heading = find(key)?.[0];
    return heading === undefined ? undefined : parts.find((p) => p.heading === heading);
  };
  const summary = (key: BriefShort) => part(key)?.summary ?? [];
  const short = (key: BriefShort) => summary(key)[0] ?? firstSentence(text(key));
  const listed = (key: 'must' | 'later') => {
    const all = items(text(key));
    const shown = summary(key).length ? summary(key) : all;
    return { shown, count: Math.max(all.length, shown.length) };
  };
  const must = listed('must');
  const later = listed('later');
  const kind = facts?.kind?.toUpperCase() as 'B2B' | 'B2C' | undefined;
  const line = kindLine(short('kind'));
  const read: Partial<Record<BriefShort, BriefPart>> = {};
  for (const key of ['what', 'who', 'kind', 'earns', 'must', 'later'] as const) {
    const found = part(key);
    if (found?.text) read[key] = { heading: found.heading, text: found.text };
  }
  const whole = parts.filter((p) => p.text).map(({ heading, text }) => ({ heading, text }));
  return {
    what: short('what'),
    who: summary('who').length
      ? summary('who').map(whoRow)
      : firstList(text('who')).map((role) => ({ role })),
    kind,
    ...(line ? { kindLine: line } : {}),
    earns: short('earns'),
    must: must.shown,
    ...(must.count > must.shown.length ? { mustCount: must.count } : {}),
    later: later.shown,
    ...(later.count > later.shown.length ? { laterCount: later.count } : {}),
    questions: questionLines(text('questions')),
    ...(Object.keys(read).length ? { read } : {}),
    ...(whole.length ? { whole } : {}),
  };
}
