// The console's languages besides English, each loaded on demand, so the bundle carries English
// alone. Every language has its own loader file here; a translation edits only its own.
import type { LanguageLoaders } from '@buffcore/i18n';

export const adminLanguages: LanguageLoaders = {
  zh: () => import('./zh.ts'),
  ja: () => import('./ja.ts'),
  ko: () => import('./ko.ts'),
  es: () => import('./es.ts'),
  fr: () => import('./fr.ts'),
  pt: () => import('./pt.ts'),
  tr: () => import('./tr.ts'),
  ru: () => import('./ru.ts'),
};
