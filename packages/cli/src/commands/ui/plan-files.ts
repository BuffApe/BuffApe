import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { approvalHolds, approvalSchema } from '@buffcore/contracts/approvals';
import type { PlanFacts } from '@buffcore/contracts/workbench';
import { type Change, readChange } from '../change-file.ts';
import { fourAtATime, needsPrototype, readTree } from '../change-screens.ts';
import { resolveMode } from '../design/state.ts';
import { brandMatches, brandPreview } from './brand-approval.ts';
import { changeDetail } from './plan-details.ts';
import { planHistory } from './plan-history.ts';
import { parseJourneys } from './plan-journeys.ts';
import { readNotThis } from './plan-not.ts';
import { structureFacts } from './plan-structure.ts';
import { stepFiles } from './save-ownership.ts';

export { parseJourneys } from './plan-journeys.ts';

export const withoutComments = (text: string) => text.replace(/<!--[\s\S]*?(?:-->|$)/g, '');

async function rawTextAt(root: string, file: string): Promise<string | null> {
  try {
    return await readFile(join(root, file), 'utf8');
  } catch {
    return null;
  }
}

export async function textAt(root: string, file: string): Promise<string | null> {
  const text = await rawTextAt(root, file);
  return text === null ? null : withoutComments(text);
}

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
export function briefSection(text: string): string {
  const lines: string[] = [];
  for (const raw of plain(text).split(/\r?\n/)) {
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

/** The base change reader's list grammar; prose never becomes an inferred step. */
export function stepItems(
  text: string,
  read: (text: string, index: number) => string = plain,
): string[] {
  const items: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const match = /^\s*(?:[-*+]|\d+[.)])\s+(.+)$/.exec(raw);
    if (match) items.push(read(match[1] ?? '', items.length));
    else if (raw.trim() && /^\s+/.test(raw) && items.length)
      items[items.length - 1] += ` ${read(raw, items.length - 1)}`;
  }
  return items;
}

export const journeyStepItems = (text: string) =>
  plain(text)
    .split(/\s*\u2192\s*/)
    .filter(Boolean);

/** Section headings stay as written; the template's prompts are not answers. */
export async function readBrief(root: string): Promise<PlanFacts['brief']> {
  return parseBrief(await rawTextAt(root, stepFiles.brief[0]));
}

export function parseBrief(text: string | null): PlanFacts['brief'] {
  if (text === null) return null;
  const sections: Record<string, string> = {};
  for (const { heading, body } of planSections(withoutComments(text))) {
    sections[heading] = briefSection(body);
  }
  const kindSection = Object.entries(sections).find(([heading]) => /b2b|b2c|kind/i.test(heading));
  const kind = /\bb2([bc])\b/i.exec(kindSection?.[1] ?? '')?.[1]?.toLowerCase();
  return { sections, ...(kind ? { kind: kind === 'b' ? 'b2b' : 'b2c' } : {}) };
}

/** Only actual milestone headings and their change ids; commented examples stay unanswered. */
export async function readRoadmap(root: string): Promise<PlanFacts['milestones']> {
  return parseRoadmap((await rawTextAt(root, stepFiles.plan[0])) ?? '');
}

export function parseRoadmap(text: string): PlanFacts['milestones'] {
  return withoutComments(text)
    .split(/^##\s+/m)
    .slice(1)
    .flatMap((part) => {
      const [heading = '', ...body] = part.split(/\r?\n/);
      const name = answer(heading);
      const changes = [...body.join('\n').matchAll(/^\s*-\s+(C-\d{3,})\b/gm)].map(
        (match) => match[1] as string,
      );
      return name ? [{ name, changes }] : [];
    });
}

/** Read the template's Core paths table, grouped by actor and optional Where/Surface column. */
export async function readJourneys(root: string): Promise<PlanFacts['journeys']> {
  return parseJourneys((await rawTextAt(root, stepFiles.journeys[0])) ?? '');
}

/** Done follows main's history, with a surviving merged branch as another source. */
export async function changeStates(
  root: string,
  changes: readonly Change[],
): Promise<PlanFacts['changes']> {
  if (!changes.length) return [];
  const { main, branches, done, onMain } = await planHistory(root, changes);
  // Only a change that declares it in its working file, and is not yet merged, is asked of main:
  // one async listing, then one read each, never a git call that blocks the poll.
  const asked = changes.filter((change) => change.noScreens && !done?.has(change));
  const rows = main && asked.length ? await readTree(root, main).catch(() => []) : [];
  const needs = await fourAtATime(asked, (change) => needsPrototype(root, change.id, rows));
  const waived = new Set(asked.flatMap((change, at) => (needs[at] ? [] : [change.id])));
  return changes.map((change) => ({
    id: change.id,
    title: change.title,
    milestone: change.milestone,
    ...(change.journey ? { journey: change.journey } : {}),
    type: change.type,
    dependsOn: change.dependsOn,
    touches: Object.values(change.touches).flat(),
    // Only what main commits counts, the read the server's coding approval makes as well.
    ...(waived.has(change.id) ? { noScreens: true as const } : {}),
    ...(onMain?.has(change) ? { completedOnMain: true as const } : {}),
    branch: change.branch,
    ...changeDetail(change),
    state: done?.has(change) ? 'merged' : branches.has(change.branch) ? 'started' : 'planned',
  }));
}

export async function readPlanChanges(root: string): Promise<Change[]> {
  const files = await readdir(join(root, stepFiles.plan[1])).catch(() => []);
  const changes = await Promise.all(
    files
      .filter((file) => file.endsWith('.md'))
      .sort()
      .map(async (file) => {
        const text = await rawTextAt(root, `${stepFiles.plan[1]}${file}`);
        if (text === null) return [];
        const change = readChange(file, text);
        return 'field' in change ? [] : [change];
      }),
  );
  return changes.flat();
}

/** Only a short, one-line first paragraph names a direction; prose stays in DESIGN.md. */
function directionName(body: string): string | undefined {
  const [first = '', next = ''] = body.trim().split(/\r?\n/);
  if (next.trim()) return;
  const name = plain(first.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ''));
  return name && name.length <= 40 && !/[.!?]$/.test(name) ? name : undefined;
}

async function readBrandWords(root: string) {
  const text = (await textAt(root, 'design/DESIGN.md')) ?? '';
  const sections = text.split(/^##\s+/m).slice(1);
  const section = (heading: RegExp) => {
    const part = sections.find((part) => heading.test(part));
    return part?.split(/\r?\n/).slice(1).join('\n') ?? '';
  };
  const themeDirection = directionName(section(/^(?:direction|dirección)\b/i));
  const themeVoice =
    plain(section(/^(?:voice|voz)\b/i))
      .replace(/\s+/g, ' ')
      .trim() || undefined;
  return {
    ...(themeDirection ? { themeDirection } : {}),
    ...(themeVoice ? { themeVoice } : {}),
  };
}

async function readBrand(
  root: string,
  hostedAuthority = false,
): Promise<
  Pick<
    PlanFacts,
    | 'brand'
    | 'brandChanged'
    | 'theme'
    | 'themeDirection'
    | 'themeVoice'
    | 'themeColors'
    | 'themeFingerprint'
  >
> {
  const [preview, words] = await Promise.all([
    brandPreview(root).catch(() => undefined),
    readBrandWords(root),
  ]);
  const tokens = preview && resolveMode(preview.theme, 'light');
  const themeColors =
    tokens &&
    Object.fromEntries(
      ['brand-solid', 'brand-tint', 'surface-page', 'text-strong'].flatMap((name) => {
        const value = tokens[name];
        return value === undefined ? [] : [[name, value]];
      }),
    );
  const facts = {
    brand: null,
    ...words,
    ...(preview
      ? { theme: preview.direction, themeColors, themeFingerprint: preview.fingerprint }
      : {}),
  };
  if (hostedAuthority) return facts;
  try {
    const text = await textAt(root, 'design/approval.json');
    const brand = approvalSchema.safeParse(JSON.parse(text ?? 'null'));
    if (!brand.success || brand.data.kind !== 'brand' || !brand.data.signatures.length)
      return facts;
    if (!(await brandMatches(root, brand.data, preview?.fingerprint)))
      return { ...facts, brandChanged: true };
    return { ...facts, brand: approvalHolds(brand.data, new Date()) ? brand.data : null };
  } catch {
    return facts;
  }
}

export async function readPlan(root: string, hostedAuthority = false): Promise<PlanFacts> {
  const [brief, milestones, journeys, changes, brand, structure, notThis] = await Promise.all([
    readBrief(root),
    readRoadmap(root),
    readJourneys(root),
    readPlanChanges(root),
    readBrand(root, hostedAuthority),
    structureFacts(root),
    readNotThis(root),
  ]);
  return {
    brief,
    milestones,
    journeys,
    notThis,
    ...(structure ? { structure } : {}),
    changes: await changeStates(root, changes),
    ...brand,
  };
}
