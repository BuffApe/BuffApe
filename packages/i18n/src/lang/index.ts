// BuffCore's own strings (errors, validation) in the seven languages not built into `createI18n`
// (English and Spanish are), loaded on demand with `loadLanguage`, so a console bundle carries
// none of them. Every language has its own loader file here, reading its `locales/<code>.json`;
// a translation fills that file and edits nothing here.
import type { LanguageLoaders } from '../languages.ts';

export const coreLanguages: LanguageLoaders = {
  zh: () => import('./zh.ts'),
  ja: () => import('./ja.ts'),
  ko: () => import('./ko.ts'),
  fr: () => import('./fr.ts'),
  pt: () => import('./pt.ts'),
  tr: () => import('./tr.ts'),
  ru: () => import('./ru.ts'),
};
