// The words `ape prototype prune` prints, in the person's language.
import { createI18n } from '@buffcore/i18n';
import { en } from './prune.en.ts';
import { es } from './prune.es.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
const locale = () =>
  /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en';

export const pruneText = (key: string, values?: Record<string, unknown>) =>
  messages.t(locale(), key, values);
