import { compareVersions } from './upgrade-files.ts';
import { parseChangelog } from './upgrade-notes.ts';

/**
 * Each release section of `CHANGELOG.md` opens with a Highlights block: a `**Highlights**` line,
 * then one to five list lines, each `- New: …`, `- Better: …`, `- Fixed: …` or `- Security: …`.
 * The cut copies the last ten into `@buffcore/cli`'s `package.json` as `highlights` (contract 6).
 * A release's `notesFor` comes from its upgrade notes: `every` for a group for every product,
 * and each feature a group names.
 */

export const KINDS = ['new', 'better', 'fixed', 'security'] as const;
export type HighlightKind = (typeof KINDS)[number];

export interface Highlight {
  kind: HighlightKind;
  text: string;
}

export interface ReleaseHighlights {
  version: string;
  date: string;
  lines: Highlight[];
  notesFor: string[];
}

export const MAX_LINES = 5;
const KEEP = 10;
const LINE = /^- (New|Better|Fixed|Security): (\S.*)$/;

const isHighlight = (line: unknown): line is Highlight =>
  !!line &&
  KINDS.includes((line as Highlight).kind) &&
  typeof (line as Highlight).text === 'string';

/** A manifest's or the cache's `highlights`, the entries of the right shape; null when it isn't a list. */
export function validHighlights(value: unknown): ReleaseHighlights[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter(
    (entry): entry is ReleaseHighlights =>
      !!entry &&
      typeof entry.version === 'string' &&
      typeof entry.date === 'string' &&
      Array.isArray(entry.lines) &&
      entry.lines.every(isHighlight) &&
      Array.isArray(entry.notesFor) &&
      entry.notesFor.every((key: unknown) => typeof key === 'string'),
  );
}

/** Sections up to this release came before the Highlights block; the check skips them. */
export const HIGHLIGHTS_FROM = '0.8.54';

/** The section's Highlights lines, or null when it does not open with a block. */
export function highlightsOf(section: string): Highlight[] | null {
  const lines = section.replace(/\r\n/g, '\n').split('\n').slice(1);
  let at = lines.findIndex((line) => line.trim() !== '');
  if (lines[at]?.trim() !== '**Highlights**') return null;
  at++;
  while (lines[at]?.trim() === '') at++;
  const found: Highlight[] = [];
  for (let match = LINE.exec(lines[at] ?? ''); match; match = LINE.exec(lines[++at] ?? ''))
    found.push({ kind: (match[1] ?? '').toLowerCase() as HighlightKind, text: match[2] ?? '' });
  return found;
}

const sections = (changelog: string) => changelog.replace(/\r\n/g, '\n').split(/^(?=## )/m);

/** `every` when a notes group is for every product, then each feature a group names. */
function notesFor(changelog: string, version: string): string[] {
  const groups = parseChangelog(changelog).find((r) => r.version === version)?.groups ?? [];
  const named = new Set(groups.flatMap((group) => group.features));
  return [...(groups.some((group) => group.features.length === 0) ? ['every'] : []), ...named];
}

/** Every released section with a Highlights block, newest first as written. */
export function parseHighlights(changelog: string): ReleaseHighlights[] {
  return sections(changelog).flatMap((section) => {
    const head = section.match(/^## v(\d+\.\d+\.\d+)(?:\s*\((\d{4}-\d{2}-\d{2})\))?/);
    const lines = head?.[1] ? highlightsOf(section) : null;
    if (!head?.[1] || !lines?.length) return [];
    return [
      { version: head[1], date: head[2] ?? '', lines, notesFor: notesFor(changelog, head[1]) },
    ];
  });
}

/** What the cut writes into `package.json`: the last ten releases with highlights. */
export const cutHighlights = (changelog: string) => parseHighlights(changelog).slice(0, KEEP);

/**
 * The sections that must open with a Highlights block and don't, or hold more than five lines:
 * every release after `HIGHLIGHTS_FROM`, and `## Unreleased` once it has entries.
 */
export function highlightsProblems(changelog: string): string[] {
  return sections(changelog).flatMap((section) => {
    const name = section.match(/^## (Unreleased|v(\d+\.\d+\.\d+))/);
    if (!name) return [];
    const version = name[2];
    if (version && compareVersions(version, HIGHLIGHTS_FROM) <= 0) return [];
    if (!version && !/^- /m.test(section)) return [];
    const lines = highlightsOf(section);
    if (!lines?.length) return [`${name[1]}: no Highlights block at the top`];
    if (lines.length > MAX_LINES) return [`${name[1]}: ${lines.length} highlights, at most 5`];
    return [];
  });
}

/**
 * `package.json`'s text with `highlights` set from the changelog (the cut, `pnpm --filter
 * @buffcore/cli highlights`). Every other field stays where it was; the output is stable.
 */
export function withHighlights(packageJson: string, changelog: string): string {
  const manifest = JSON.parse(packageJson) as Record<string, unknown>;
  manifest.highlights = cutHighlights(changelog);
  return `${JSON.stringify(manifest, null, 2)}\n`;
}
