import { createI18n } from '@buffcore/i18n';
import { en } from './save-route.en.ts';
import { es } from './save-route.es.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
export const locale = (): 'en' | 'es' =>
  /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en';
export const t = (
  key: keyof typeof en,
  values?: Record<string, string | number>,
  language = locale(),
) => messages.t(language, key, values);

export const names = (files: string[]) => files.map((file) => JSON.stringify(file)).join(', ');
