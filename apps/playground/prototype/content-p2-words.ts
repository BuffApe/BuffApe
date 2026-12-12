import { createI18n } from '@buffcore/i18n';
import { useLocale } from '@buffcore/i18n/react';
import en from './content-p2.en.ts';
import es from './content-p2.es.json' with { type: 'json' };

/** Draft P2's words, kept beside its scenes until the public pages are built in `@buffcore/publish`. */
const words = createI18n({ catalogs: [{ en, es }], pseudo: true });
export function useP2T() {
  const { locale } = useLocale();
  return (key: string, values?: Record<string, unknown>) => words.t(locale, key, values);
}
