import { type Catalog, keyedLanguages, type LanguageLoaders } from '@buffcore/i18n';

/**
 * What a package's `./app` entry gives the app shell (the kernel contract §4): the strings of its
 * screens, `export default defineAppExtension({ key, catalog })`. Its screens stay the product's
 * routes, one line each (`export { FeedbackScreen as default } from '@buffcore/feedback/app'`);
 * `ape add` lists each installed one in the app's `extensions.gen.ts`.
 */
export interface AppExtension {
  /** The package's key: each of its strings starts with it. */
  key: string;
  catalog?: Catalog;
  /** Its strings in the other languages, each loaded when someone picks it (`i18n/lang/index.ts`). */
  languages?: LanguageLoaders;
}

export const defineAppExtension = (extension: AppExtension): AppExtension => extension;

/** The extensions' languages loaded on demand, for `loadLanguage`. */
export const extensionLanguages = (extensions: readonly AppExtension[]): LanguageLoaders[] =>
  extensions.flatMap((e) => (e.languages ? [keyedLanguages(e.key, e.languages)] : []));

/** The extensions' strings, refusing one named without its extension's key. */
export function extensionCatalogs(extensions: readonly AppExtension[]): Catalog[] {
  const problems = extensions.flatMap(({ key, catalog }) => {
    const names = [...new Set(Object.values(catalog ?? {}).flatMap((m) => Object.keys(m)))];
    const stray = names.filter((name) => !name.startsWith(`${key}.`));
    return stray.length
      ? [
          `App extension "${key}": strings ${stray.slice(0, 3).join(', ')} must start with "${key}.".`,
        ]
      : [];
  });
  if (problems.length) throw new Error(problems.join('\n'));
  return extensions.flatMap((e) => (e.catalog ? [e.catalog] : []));
}
