import type { RouteDef } from '@buffcore/contracts';
import { CONSOLE_LANGUAGES, createI18n, type T } from '@buffcore/i18n';
import { aiDoorProblems, MIN_AI_DESCRIPTION_LENGTH } from './ai-doors.ts';
import { en } from './extension-offers.en.ts';
import es from './extension-offers.es.json' with { type: 'json' };
import { offerLanguages } from './lang/index.ts';
import type { ModuleManifest } from './module.ts';

const messages = createI18n({ catalogs: [{ en, es, ...offerLanguages }] });

/** The terminal's language (`LANG=fr_FR.UTF-8` → `fr`) when it is one of the nine, else English. */
const locale = () => {
  const code = (process.env.LC_ALL || process.env.LANG || '').split(/[-_.]/)[0]?.toLowerCase();
  return (CONSOLE_LANGUAGES as readonly string[]).find((language) => language === code) ?? 'en';
};

export function extensionLabel(key: string, name?: string): string {
  const t = messages.forLocale(locale());
  return t('extension.diagnostics.label', { key, packageName: name ? ` (${name})` : '' });
}

function offerRules(key: string, route: RouteDef, t: T): string[] {
  const problems: string[] = [];
  if (route.method !== 'GET') {
    if (!route.action) problems.push(t('extension.offers.action'));
    if (/^send(?:_|$)/.test(route.name) && route.carries === undefined) {
      problems.push(t('extension.offers.carries'));
    }
  }
  for (const { problem } of aiDoorProblems([{ key, route }])) {
    if (problem === 'no_description') problems.push(t('extension.offers.description'));
    if (problem === 'thin_description') {
      problems.push(
        t('extension.offers.descriptionLength', { minimum: MIN_AI_DESCRIPTION_LENGTH }),
      );
    }
  }
  return problems;
}

/** One diagnostic for the extension's offers and uses, keeping each route beside its rules. */
export function actionProblem(m: ModuleManifest): string | undefined {
  const { offers, uses } = m.extension ?? {};
  if (!offers?.length && !uses?.length) return;
  const language = locale();
  const t = messages.forLocale(language);
  const list = new Intl.ListFormat(language, { type: 'conjunction' });
  const problems: string[] = [];
  for (const key of new Set(offers)) {
    const route = m.routes?.find(({ route }) => `${m.key}.${route.name}` === key)?.route;
    if (!route) {
      problems.push(t('extension.offers.unknown', { key }));
      continue;
    }
    const rules = offerRules(key, route, t);
    if (rules.length) {
      const { method, path } = route;
      problems.push(t('extension.offers.route', { key, method, path, rules: list.format(rules) }));
    }
  }
  for (const key of new Set(uses)) {
    if (key.startsWith(`${m.key}.`)) problems.push(t('extension.uses.own', { key }));
  }
  return problems.length ? problems.join('. ') : undefined;
}
