// The payments console section's strings in the languages beyond English and Spanish, each loaded on demand,
// so a bundle carries none of them. Every language has its own loader file here; a translation
// edits only its own.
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
