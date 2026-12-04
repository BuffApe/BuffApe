// Process documents agents read again and again (the plan, the design, the critique, the change
// files) stay small enough to read. Past a size, `ape size` prints a warning; it never fails.
import { createI18n } from '@buffcore/i18n';
import { en } from './size-docs.en.ts';
import { es } from './size-docs.es.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
const KB = 1024;

/** The first rule a path matches sets its limit and its advice. */
const RULES = [
  { match: /(^|\/)design\/critique\.md$/, limit: 40 * KB, advice: 'size.docCritique' },
  { match: /(^|\/)plan\/changes\/[^/]+\.md$/, limit: 15 * KB, advice: 'size.docChange' },
  { match: /(^|\/)(design|plan)\/.+\.md$/, limit: 50 * KB, advice: 'size.docOther' },
] as const;

/** Whether `ape size` weighs this path as a process document. */
export const isProcessDoc = (path: string) => RULES.some((rule) => rule.match.test(path));

/** One warning line per process document past its limit, in the person's language. */
export function docSizeWarnings(
  files: readonly { path: string; bytes: number }[],
  locale: 'en' | 'es' = 'en',
): string[] {
  const t = (key: string, values?: Record<string, unknown>) => messages.t(locale, key, values);
  return files.flatMap(({ path, bytes }) => {
    const rule = RULES.find((r) => r.match.test(path));
    if (!rule || bytes <= rule.limit) return [];
    const size = Math.round(bytes / KB);
    return [t('size.docWarning', { path, size, limit: rule.limit / KB, advice: t(rule.advice) })];
  });
}

/** The person's language for the warnings, from the environment. */
export const docLocale = (): 'en' | 'es' =>
  /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en';
