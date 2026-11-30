import { type CatalogProblem, checkCatalogs, type Messages } from './catalog.ts';

/** The language every string is written in: each other language a product offers is checked against it. */
export const SOURCE_LOCALE = 'en';

export interface StringCheck {
  /** Strings in the English source. */
  total: number;
  /** The languages checked: those the product offers, English left out. */
  locales: string[];
  /**
   * Exactly what `ape i18n check` lists, in its order: English messages that don't parse, then
   * each language's missing keys, broken placeholders and keys nothing defines in English.
   */
  problems: CatalogProblem[];
}

/**
 * The one way to count strings (`ape i18n check` and Content › Translations both call it):
 * `merged` is every catalog merged per language (`mergeCatalogs`), `offered` the product's
 * `locales`. A regional language with no catalog of its own (`es-US`) is read from its base
 * language (`es`), as it is when the app runs.
 */
export function checkStrings(
  merged: Record<string, Messages>,
  offered: readonly string[],
): StringCheck {
  const source = merged[SOURCE_LOCALE] ?? {};
  const locales = offered.filter((locale) => locale !== SOURCE_LOCALE);
  const translations = Object.fromEntries(
    locales.map((l) => [l, merged[l] ?? merged[l.split('-')[0] as string] ?? {}]),
  );
  return {
    total: Object.keys(source).length,
    locales,
    problems: checkCatalogs(source, translations),
  };
}
