import { createI18n, matchLocale } from '@buffcore/i18n';
import { en } from '../commands/report.en.ts';
import { es } from '../commands/report.es.ts';

/** The words of `ape report` and of the report's own detail values, in the terminal's language. */
const messages = createI18n({ catalogs: [{ en, es }] });
export const reportT = (key: keyof typeof en, values?: Record<string, string>) =>
  messages.t(
    matchLocale(
      (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
        .replace('_', '-')
        .split('.')[0],
      messages.locales,
    ),
    key,
    values,
  );
export const reportKeys = en;
