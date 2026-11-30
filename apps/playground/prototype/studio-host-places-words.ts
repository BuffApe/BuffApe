import { createI18n } from '@buffcore/i18n';
import { useLocale } from '@buffcore/i18n/react';
import en from './studio-host-places.en.ts';
import es from './studio-host-places.es.json' with { type: 'json' };

/** The playground's synthetic host copy, outside the shipped adapter. */
const words = createI18n({ catalogs: [{ en, es }], pseudo: true });
export function useHostPlaceT() {
  const { locale } = useLocale();
  return (key: string) => words.t(locale, key);
}
