// What Content › Translations shows (v0.6, version P2): the shapes its views take. The container
// (`TranslationsScreen`, S20) maps them from the coverage route (S11), which counts strings with
// the same function as `ape i18n check`, and content variants against their English source.

/** How much of one offered language is there. */
export interface LanguageCoverage {
  locale: string;
  /** The language the others are translated from (English). */
  source: boolean;
  /** The apps' and the console's strings, in every catalog. */
  strings: { total: number; missing: number };
  /** Content items of kinds that translate: a variant missing, or older than its source. */
  content: { total: number; missing: number; outdated: number };
}

/** A string with no translation in a language. */
export interface MissingString {
  /** The catalog's key, e.g. `app.notes.empty`. */
  key: string;
  /** The English text when the console has the string's catalog (its own, the product's console's); else null. */
  english: string | null;
}

/** A content item whose variant in a language is missing or behind its source. */
export interface ContentGap {
  /** The item to open: the language's own when there is one, else the English one. */
  id: string;
  key: string;
  /** Its kind's name, in the reader's language. */
  kind: string;
  state: 'missing' | 'outdated';
}

/** One language's gaps. */
export interface LanguageGaps {
  coverage: LanguageCoverage;
  strings: readonly MissingString[];
  content: readonly ContentGap[];
}
