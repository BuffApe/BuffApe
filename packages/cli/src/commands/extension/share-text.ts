import { createI18n } from '@buffcore/i18n';
import { en } from './share.en.ts';
import { es } from './share.es.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
/** The words of `ape extension new` and `ape extension pack`, in the terminal's language. */
export const t = (key: keyof typeof en, values?: Record<string, unknown>) =>
  messages.t(
    /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
    key,
    values,
  );
