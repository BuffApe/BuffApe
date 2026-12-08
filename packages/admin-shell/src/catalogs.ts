// The console's, the workbench's and the studio's strings in English and Spanish at once, for tests, the CLI and a
// product that hands them to `createI18n` itself. The console and the studio never import this
// file: they carry English alone and load the language a person reads (`adminLanguages`,
// `studioLanguages`), so their bundles hold no other language.
export { adminCatalog } from './i18n/index.ts';
export { workbenchCatalog } from './workbench/catalog.ts';
export { studioCatalog } from './workbench/studio/i18n/index.ts';
