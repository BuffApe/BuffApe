// `@buffcore/site/admin`: the site extension's words in the console. Its pages are edited in
// publish's Content screens (the editor draws each section's settings form from its schema), so
// site adds no screen of its own: only the names of its sections and templates, in every language.
import type { Catalog, LanguageLoaders } from '@buffcore/i18n';
import en from '../locales/en.ts';
import es from '../locales/es.json' with { type: 'json' };

export const catalog: Catalog = { en, es };

export const languages: LanguageLoaders = {
  zh: () => import('../locales/lang/zh.ts'),
  ja: () => import('../locales/lang/ja.ts'),
  ko: () => import('../locales/lang/ko.ts'),
  fr: () => import('../locales/lang/fr.ts'),
  pt: () => import('../locales/lang/pt.ts'),
  tr: () => import('../locales/lang/tr.ts'),
  ru: () => import('../locales/lang/ru.ts'),
};

/** The console's extension (admin-shell's `AdminExtension`): words only, no section. */
export default { key: 'site', catalog, languages };
