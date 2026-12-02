import { createI18n } from '@buffcore/i18n';
import { useLocale } from '@buffcore/i18n/react';
import en from './studio-host-more.en.ts';
import es from './studio-host-more.es.json' with { type: 'json' };

/** The playground's synthetic host copy, outside the shipped adapter. */
const words = createI18n({ catalogs: [{ en, es }], pseudo: true });
export function useHostMoreT() {
  const { locale } = useLocale();
  return (key: string, values?: Record<string, string>) => words.t(locale, key, values);
}
