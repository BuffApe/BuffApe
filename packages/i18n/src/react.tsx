import { createContext, type ReactNode, useContext } from 'react';
import { I18nextProvider, useTranslation } from 'react-i18next';
import type { T, Translator } from './i18n.ts';
import { type LanguageLoaders, type LanguageSwitch, switchLanguage } from './languages.ts';
import { isRtl } from './locale.ts';

/** The translator and the languages it loads on demand, for `useLocale`'s setter. */
const Loading = createContext<LanguageSwitch>({ languages: [] });

/**
 * Give a React tree its translator (admin console, web and native apps). `languages`: catalogs
 * loaded when someone picks their language (`loadLanguage`), so a bundle carries English alone.
 */
export function I18nProvider({
  translator,
  languages = [],
  children,
}: {
  translator: Translator;
  languages?: readonly LanguageLoaders[];
  children: ReactNode;
}) {
  return (
    <Loading.Provider value={{ translator, languages }}>
      <I18nextProvider i18n={translator.instance}>{children}</I18nextProvider>
    </Loading.Provider>
  );
}

/** `t` in the current language; re-renders when the language changes. */
export function useT(): T {
  const { t } = useTranslation();
  return (key, values) => t(key, values ?? {}) as string;
}

/** The current locale, its direction, and a setter, which loads the language first if it must. */
export function useLocale(): {
  locale: string;
  dir: 'ltr' | 'rtl';
  setLocale: (locale: string) => Promise<unknown>;
} {
  const { i18n } = useTranslation();
  const loading = useContext(Loading);
  const locale = i18n.language;
  return {
    locale,
    dir: isRtl(locale) ? 'rtl' : 'ltr',
    setLocale: (next) => switchLanguage(i18n, next, loading),
  };
}
