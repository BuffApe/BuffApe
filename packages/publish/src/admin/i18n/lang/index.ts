// The Content screens' strings beyond English and Spanish, each loaded on demand.
import type { LanguageLoaders } from '@buffcore/i18n';

export const adminLanguages: LanguageLoaders = {
  zh: () => import('./zh.ts'),
  ja: () => import('./ja.ts'),
  ko: () => import('./ko.ts'),
  fr: () => import('./fr.ts'),
  pt: () => import('./pt.ts'),
  tr: () => import('./tr.ts'),
  ru: () => import('./ru.ts'),
};
