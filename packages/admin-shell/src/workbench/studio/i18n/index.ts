// The studio's strings: the frame's, the loop's pages', and (later) the product's places'.
import type { Catalog } from '@buffcore/i18n';
import { studioEnglish } from './english.ts';
import spanish from './lang/es.ts';

export { studioEnglish } from './english.ts';
export { studioLanguages } from './lang/index.ts';

/**
 * The studio's strings (the workbench's included) in English and Spanish at once, for tests. The
 * studio itself carries English alone and loads the language a person reads (`studioLanguages`).
 */
export const studioCatalog: Catalog = { en: studioEnglish, es: spanish };
