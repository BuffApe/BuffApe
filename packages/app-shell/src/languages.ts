import { fallbackChain, type LanguageLoaders, loadLanguage, type Translator } from '@buffcore/i18n';
import { useEffect, useState } from 'react';

/**
 * Whether a locale's strings must be loaded before it shows: one of the languages loaded on demand
 * (`lang/`). English and Spanish are in the bundle, so they never wait.
 */
export const loadsLanguage = (locale: string, sets: readonly LanguageLoaders[]): boolean =>
  fallbackChain(locale).some((code) => sets.some((set) => set[code]));

/**
 * Load a translator's language when it is one of those, for a page that must not show English
 * first (a prototype scene's screenshot). True once it can show; at once for English and Spanish.
 */
export function useLanguageReady(
  translator: Translator,
  locale: string,
  sets: readonly LanguageLoaders[],
): boolean {
  const needed = loadsLanguage(locale, sets);
  const [loaded, setLoaded] = useState<Translator>();
  useEffect(() => {
    if (!needed) return;
    let live = true;
    void loadLanguage(translator, locale, sets).then(() => {
      if (live) setLoaded(translator);
    });
    return () => {
      live = false;
    };
  }, [translator, locale, needed, sets]);
  return !needed || loaded === translator;
}

/** How long the shell waits for its start language before it shows in English. */
export const START_WAIT_MS = 3000;

/** Settles when `work` does, or after `ms`, whichever comes first; never rejects. */
export function waitAtMost(work: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    work.then(done, done);
  });
}
