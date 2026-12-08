import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { approvalHolds, approvalSchema } from '@buffcore/contracts/approvals';
import type { PlanFacts } from '@buffcore/contracts/workbench';
import { type Change, readChange } from '../change-file.ts';
import { fourAtATime, needsPrototype, readTree } from '../change-screens.ts';
import { loadLooks, lookFacts, readStudy } from '../design/looks.ts';
import { resolveMode } from '../design/state.ts';
import { brandMatches, brandPreview } from './brand-approval.ts';
import { answer, parseBrief, plain, withoutComments } from './plan-brief.ts';
import { changeDetail } from './plan-details.ts';
import { readPlanExtensions } from './plan-extensions.ts';
import { planHistory } from './plan-history.ts';
import { parseJourneys } from './plan-journeys.ts';
import { readNotThis } from './plan-not.ts';
import { structureFacts } from './plan-structure.ts';
import { readInside } from './real-file.ts';
import { stepFiles } from './save-ownership.ts';

export {
  answer,
  briefSection,
  parseBrief,
  plain,
  planSections,
  withoutComments,
} from './plan-brief.ts';
export { parseJourneys } from './plan-journeys.ts';

/** A plan file's text, only when it is a regular file whose real path stays in the product. */
async function rawTextAt(root: string, file: string): Promise<string | null> {
  try {
    const read = await readInside(join(root, file), [root]);
    return read === undefined ? null : read.bytes.toString('utf8');
  } catch {
    return null;
  }
}

export async function textAt(root: string, file: string): Promise<string | null> {
  const text = await rawTextAt(root, file);
  return text === null ? null : withoutComments(text);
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
    | 'themeKey'
    | 'study'
    | 'looks'
  >
> {
  const [preview, words, study, looks] = await Promise.all([
    brandPreview(root).catch(() => undefined),
    readBrandWords(root),
    readStudy(root).catch(() => undefined),
    loadLooks(root),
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
      ? {
          theme: preview.direction,
          themeKey: preview.theme.key,
          themeColors,
          themeFingerprint: preview.fingerprint,
        }
      : {}),
    ...(study ? { study } : {}),
    ...(looks.length ? { looks: looks.map(lookFacts) } : {}),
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
  const [brief, milestones, journeys, changes, brand, structure, notThis, extensions] =
    await Promise.all([
      readBrief(root),
      readRoadmap(root),
      readJourneys(root),
      readPlanChanges(root),
      readBrand(root, hostedAuthority),
      structureFacts(root),
      readNotThis(root),
      readPlanExtensions(root),
    ]);
  return {
    brief,
    milestones,
    ...(extensions ? { extensions } : {}),
    journeys,
    notThis,
    ...(structure ? { structure } : {}),
    changes: await changeStates(root, changes),
    ...brand,
  };
}
