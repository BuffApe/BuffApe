// Journeys say who they are for: each row of `plan/journeys.md` names its Actor, and each journey in
// `prototype/journeys.ts` its `role` (one of the people in plan/journeys.md). A static read; a
// journey with no role is a warning, never a failure.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createI18n } from '@buffcore/i18n';
import { en } from './tells.en.ts';
import { es } from './tells.es.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.replace(/\*\*|`/g, '').trim());

/** Journey names in `plan/journeys.md` tables whose Actor column is missing or empty. */
export function planJourneysWithoutRole(text: string): string[] {
  const names: string[] = [];
  let columns: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim().startsWith('|')) {
      columns = [];
      continue;
    }
    const row = cells(line);
    if (row.includes('Journey')) {
      columns = row;
      continue;
    }
    const name = row[columns.indexOf('Journey')] ?? '';
    if (!columns.length || !name || /^[-:\s]+$/.test(name)) continue;
    const actor = columns.includes('Actor') ? (row[columns.indexOf('Actor')] ?? '') : '';
    if (!actor) names.push(name);
  }
  return names;
}

/** Journey keys in `prototype/journeys.ts` whose entry has no `role`. */
export function prototypeJourneysWithoutRole(text: string): string[] {
  return text
    .split(/(?=\bkey:\s*['"])/)
    .slice(1)
    .filter((entry) => !/\brole:\s*['"`]/.test(entry))
    .map((entry) => /^key:\s*['"]([^'"]+)/.exec(entry)?.[1] ?? '')
    .filter(Boolean);
}

const readText = (path: string) => readFile(path, 'utf8').catch(() => '');

/** One warning line per journey with no role, in the person's language. */
export async function journeyRoleWarnings(root: string): Promise<string[]> {
  const locale = /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en';
  const [plan, prototype] = await Promise.all([
    readText(join(root, 'plan', 'journeys.md')),
    readText(join(root, 'prototype', 'journeys.ts')),
  ]);
  const warn = (file: string) => (journey: string) =>
    messages.t(locale, 'design.journeyRole', { file, journey });
  return [
    ...planJourneysWithoutRole(plan).map(warn('plan/journeys.md')),
    ...prototypeJourneysWithoutRole(prototype).map(warn('prototype/journeys.ts')),
  ];
}
