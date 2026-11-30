import type { ReactNode } from 'react';
import { I18nextProvider, useTranslation } from 'react-i18next';
import type { T, Translator } from './i18n.ts';
import { isRtl } from './locale.ts';

/** Give a React tree its translator (admin console, web and native apps). */
export function I18nProvider({
  translator,
  children,
}: {
  translator: Translator;
  children: ReactNode;
}) {
  return <I18nextProvider i18n={translator.instance}>{children}</I18nextProvider>;
}

/** `t` in the current language; re-renders when the language changes. */
export function useT(): T {
  const { t } = useTranslation();
  return (key, values) => t(key, values ?? {}) as string;
}

/** The current locale, its direction, and a setter. */
export function useLocale(): {
  locale: string;
  dir: 'ltr' | 'rtl';
  setLocale: (locale: string) => Promise<unknown>;
} {
  const { i18n } = useTranslation();
  const locale = i18n.language;
  return {
    locale,
    dir: isRtl(locale) ? 'rtl' : 'ltr',
    setLocale: (next) => i18n.changeLanguage(next),
  };
}
