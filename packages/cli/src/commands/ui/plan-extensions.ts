import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  PLAN_EXTENSION_KINDS,
  type PlanExtensionKind,
  type PlanFacts,
} from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { artifact } from './plan-artifact.ts';
import { en } from './plan-extensions.en.ts';
import { es } from './plan-extensions.es.ts';

/**
 * `plan/extensions.md`: one line per capability the product needs, with the plan's answer for it.
 *
 *     - use: uploads - photos on each job
 *     - build to share: sms - texting customers, as any shop would (extra: about half a day)
 *
 * Only bullet lines are read; headings, prose and comments are the person's and stay as written,
 * so an edit anywhere else keeps every kind. An unknown kind is a problem, never a guess.
 */
export type PlanExtension = NonNullable<PlanFacts['extensions']>[number];
export interface PlanExtensionProblem {
  line: number;
  message: string;
}

const messages = createI18n({ catalogs: [{ en, es }] });
const t = (key: keyof typeof en, values?: Record<string, unknown>) =>
  messages.t(
    /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
    key,
    values,
  );

const LINE = /^\s*[-*]\s+([^:]+?):\s+(\S+)(?:\s+[-–—]\s+(.*?))?(?:\s*\(extra:\s*([^)]*)\))?\s*$/i;
const MAX = 100;
const isKind = (kind: string): kind is PlanExtensionKind =>
  (PLAN_EXTENSION_KINDS as readonly string[]).includes(kind);

/** Edits (insert, delete, change one letter) to turn one word into the other. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        (row[j] ?? 0) + 1,
        (next[j - 1] ?? 0) + 1,
        (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    row = next;
  }
  return row[b.length] ?? 0;
}

/**
 * Close to a kind: a typo of one, at most one edit for a kind of four letters or fewer (`use`),
 * two for a longer one (`requst`, `improv`, `build to shre`). `note`, `todo` and `ask` stay prose.
 */
export const nearKind = (head: string) =>
  PLAN_EXTENSION_KINDS.some((kind) => distance(head, kind) <= (kind.length <= 4 ? 1 : 2));

export function parsePlanExtensions(text: string): {
  extensions: PlanExtension[];
  problems: PlanExtensionProblem[];
} {
  const extensions: PlanExtension[] = [];
  const problems: PlanExtensionProblem[] = [];
  // Comments become blank lines of the same count, so line numbers stay the file's own.
  const lines = text
    .replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ''))
    .split(/\r?\n/);
  for (const [index, raw] of lines.entries()) {
    // Only a top-level bullet whose words before the colon are a kind, or close to one (a typo), is a
    // line of the list. Any other bullet (`- note: …`, `- todo: …`), and a nested sub-point, is the
    // person's prose and stays as written.
    const head = /^[-*]\s+([a-z]+(?: [a-z]+){0,2}):(?:\s|$)/i.exec(raw)?.[1];
    if (!head || !nearKind(head.toLowerCase())) continue;
    const line = index + 1;
    const match = LINE.exec(raw);
    if (!match) {
      problems.push({ line, message: t('planExtensions.form') });
      continue;
    }
    const kind = (match[1] ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!isKind(kind)) {
      problems.push({ line, message: t('planExtensions.kind', { kind }) });
      continue;
    }
    if (extensions.length === MAX) continue;
    const why = match[3]?.trim();
    const extra = match[4]?.trim();
    extensions.push({
      kind,
      name: (match[2] as string).slice(0, 4000),
      ...(why ? { why: why.slice(0, 4000) } : {}),
      ...(extra ? { extra: extra.slice(0, 4000) } : {}),
    });
  }
  return { extensions, problems };
}

/** One line in the file's form; `parsePlanExtensions` reads back exactly what it was given. */
export function planExtensionLine(e: PlanExtension): string {
  return `- ${e.kind}: ${e.name}${e.why ? ` - ${e.why}` : ''}${e.extra ? ` (extra: ${e.extra})` : ''}`;
}

/** The studio's read: the known lines, or absent when the file is missing, linked or too big. */
export async function readPlanExtensions(root: string): Promise<PlanExtension[] | null> {
  return artifact(root, 'extensions.md', (text) => parsePlanExtensions(text).extensions);
}

/** `ape change`'s check of the file: each line it cannot read, as a change file's problems are. */
export async function planExtensionProblems(root: string) {
  const file = 'plan/extensions.md';
  const text = await readFile(join(root, file), 'utf8').catch(() => null);
  if (text === null) return [];
  return parsePlanExtensions(text).problems.map((p) => ({
    file,
    field: String(p.line),
    message: p.message,
  }));
}
