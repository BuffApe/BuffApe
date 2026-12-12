import { createI18n } from '@buffcore/i18n';
import { useLocale } from '@buffcore/i18n/react';
import { createContext, useContext } from 'react';
import en from './content-p4.en.ts';
import es from './content-p4.es.json' with { type: 'json' };
import ar from './content-p4-words-ar.ts';

/** Draft P4's words, kept beside its scenes until the site and blog are built (CT15, CT17). */
const words = createI18n({ catalogs: [{ en, es, ar }], pseudo: true });

/** A right-to-left scene's own language (`ar`), set once by the frame. */
export const OwnLanguage = createContext<string | undefined>(undefined);

/**
 * The page's language: the viewer's, or a right-to-left scene's own. A pseudo-locale wins, so the
 * snapshot's check still finds text that skipped `t()`.
 */
export function usePageLanguage() {
  const { locale } = useLocale();
  const own = useContext(OwnLanguage);
  return own && !locale.includes('-X') ? own : locale;
}

export function useP4T() {
  const locale = usePageLanguage();
  return (key: string, values?: Record<string, unknown>) => words.t(locale, key, values);
}
