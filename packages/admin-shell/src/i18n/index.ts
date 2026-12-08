import type { Catalog } from '@buffcore/i18n';
import { adminEnglish } from './english.ts';
import spanish from './lang/es.ts';

export { adminEnglish } from './english.ts';
export { adminLanguages } from './lang/index.ts';

/**
 * The console's strings in English and Spanish at once, for tests and for products that hand them
 * to `createI18n` themselves. The console itself carries English alone and loads the language a
 * person reads (`adminLanguages`, with `loadLanguage` from `@buffcore/i18n`).
 */
export const adminCatalog: Catalog = { en: adminEnglish, es: spanish };
