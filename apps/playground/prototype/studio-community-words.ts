import { createI18n } from '@buffcore/i18n';
import { useLocale } from '@buffcore/i18n/react';
import en from './studio-community.en.ts';
import es from './studio-community.es.json' with { type: 'json' };

/** The community loop's draft words (C1), kept beside its scenes until C3, C4, C8 and C9 build them. */
const words = createI18n({ catalogs: [{ en, es }], pseudo: true });
export function useCommunityT() {
  const { locale } = useLocale();
  return (key: string, values?: Record<string, unknown>) => words.t(locale, key, values);
}
