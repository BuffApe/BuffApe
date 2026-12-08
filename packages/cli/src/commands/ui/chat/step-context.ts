import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Chat } from '@buffcore/contracts/workbench';
import { createI18n, matchLocale } from '@buffcore/i18n';
import { artifact } from '../plan-artifact.ts';
import { parseBrief, parseJourneys, parseRoadmap } from '../plan-files.ts';
import { parseNotThis } from '../plan-not.ts';
import { hasSources } from './planning-sources.ts';
import { en } from './step-context.en.ts';
import { es } from './step-context.es.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
const nextStep = {
  brief: 'plan',
  plan: 'brand',
  brand: 'journeys',
  journeys: 'structure',
  structure: 'prototype',
  prototype: 'build',
  build: 'release',
  release: 'live',
};
/** Steps whose turn points at plan/sources/ when the person brought files. */
const sourceSteps = new Set(['plan', 'journeys', 'structure', 'brand', 'prototype']);
const unknown = { state: 'unknown' } as const;
const names = (values: string[]) => values.slice(0, 12).map((value) => value.slice(0, 64));

/** Fresh facts only: no whole-plan reader (which also loads brand/code), chat or comments. */
export async function stepContext(chat: Pick<Chat, 'page'>, root: string): Promise<string> {
  const locale = matchLocale(
    (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
      .replace('_', '-')
      .split('.')[0],
    messages.locales,
  );
  const t = (key: string, values?: Record<string, unknown>) => messages.t(locale, key, values);
  const current =
    chat.page && (Object.hasOwn(nextStep, chat.page) || chat.page === 'live')
      ? chat.page
      : 'unknown';
  const next = nextStep[current as keyof typeof nextStep];
  const [brief, roadmap, journeys, notThis] = await Promise.all([
    artifact(root, 'brief.md', parseBrief),
    artifact(root, 'roadmap.md', parseRoadmap),
    artifact(root, 'journeys.md', parseJourneys),
    artifact(root, 'not-this.md', parseNotThis),
  ]);
  const sections = Object.entries(brief?.sections ?? {}).filter(([, body]) => body.trim());
  const paths = journeys?.flatMap((group) => group.names) ?? [];
  const facts = {
    current,
    ...(next ? { next } : {}),
    brief: sections.length
      ? {
          state: 'saved',
          count: sections.length,
          sections: names(sections.map(([heading]) => heading)),
        }
      : unknown,
    roadmap: roadmap?.length
      ? {
          state: 'saved',
          count: roadmap.length,
          milestones: names(roadmap.map((item) => item.name)),
        }
      : unknown,
    journeys: paths.length ? { state: 'saved', count: paths.length, names: names(paths) } : unknown,
    notThis: notThis?.length
      ? {
          state: 'saved',
          count: notThis.length,
          lines: notThis.slice(0, 20).map((line) => line.slice(0, 120)),
        }
      : unknown,
  };
  const instruction = t('step.instructions', {
    current: t(`step.${current}`),
    next: next ? t('step.next', { next: t(`step.${next}`) }) : '',
  });
  const hint =
    ['brief', 'plan', 'journeys'].includes(current) &&
    brief &&
    !Object.keys(brief.sections).some(
      (heading) => heading.replace(/#+$/, '').trim().toLowerCase() === 'read-back',
    )
      ? `${t('step.briefReadBackHint')}\n`
      : '';
  const sources =
    sourceSteps.has(current) && hasSources(root) ? `${t(`step.sources.${current}`)}\n` : '';
  const make = current === 'brand' ? brandWork(root, t) : '';
  return `${instruction}\n${hint}${make}${sources}Step context: ${JSON.stringify(facts)}\n`;
}

/**
 * The Brand step makes three looks of the product's own (a starter left as it is gives every product
 * the same look), from its study of products like it, before any look is picked. Once there are
 * looks, the turn picks or refines one. A product with an approved brand and no looks keeps its own.
 */
function brandWork(root: string, t: (key: string) => string): string {
  const design = (file: string) => existsSync(join(root, 'design', file));
  if (design('looks.ts')) return `${t('step.looks.brand')}\n`;
  return design('approval.json') ? '' : `${t('step.make.brand')}\n`;
}
