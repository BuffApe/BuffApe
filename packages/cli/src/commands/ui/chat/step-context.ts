import type { Chat } from '@buffcore/contracts/workbench';
import { createI18n, matchLocale } from '@buffcore/i18n';
import { artifact } from '../plan-artifact.ts';
import { parseBrief, parseJourneys, parseRoadmap } from '../plan-files.ts';
import { parseNotThis } from '../plan-not.ts';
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
  return `${instruction}\n${hint}Step context: ${JSON.stringify(facts)}\n`;
}
