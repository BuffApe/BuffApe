import { createI18n } from '@buffcore/i18n';
import { useLocale } from '@buffcore/i18n/react';
import en from './content-p1.en.ts';
import es from './content-p1.es.json' with { type: 'json' };

/** Draft P1's words, kept beside its scenes until the screens are built in `@buffcore/publish`. */
const words = createI18n({ catalogs: [{ en, es }], pseudo: true });
export function useP1T() {
  const { locale } = useLocale();
  return (key: string, values?: Record<string, unknown>) => words.t(locale, key, values);
}
