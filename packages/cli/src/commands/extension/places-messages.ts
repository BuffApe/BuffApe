import { createI18n } from '@buffcore/i18n';
import { en } from './places.en.ts';
import { es } from './places.es.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
export const t = (key: keyof typeof en, values?: Record<string, unknown>) =>
  messages.t(
    /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
    key,
    values,
  );
