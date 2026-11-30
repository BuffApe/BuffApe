import { createI18n } from '@buffcore/i18n';
import { en } from './studio.en.ts';
import { es } from './studio.es.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
export const studioT = (
  key: keyof typeof en,
  values?: Record<string, string | number>,
  locale = /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
) => messages.t(locale, key, values);
