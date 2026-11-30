// The coverage route's answer (`TranslationCoverage`) as Translations shows it. The source's row is
// made from the totals every language is counted against; the server's other findings (broken
// placeholders, unused keys) are `ape i18n check`'s to show in development.
import type {
  LanguageCoverage as Coverage,
  TranslationCoverage,
} from '@buffcore/contracts/content';
import type { LanguageCoverage, LanguageGaps } from './translations-types.ts';

function counts(c: Coverage): LanguageCoverage {
  const sum = (key: 'total' | 'missing' | 'outdated') =>
    c.content.kinds.reduce((n, k) => n + k[key], 0);
  return {
    locale: c.locale,
    source: false,
    strings: { total: c.strings.total, missing: c.strings.missing },
    content: { total: sum('total'), missing: sum('missing'), outdated: sum('outdated') },
  };
}

/** The source first (complete by definition), then each offered language; none offered, none. */
export function coverageRows(coverage: TranslationCoverage): LanguageCoverage[] {
  const languages = coverage.languages.map(counts);
  const first = languages[0];
  if (!first) return [];
  const source: LanguageCoverage = {
    locale: coverage.source,
    source: true,
    strings: { total: first.strings.total, missing: 0 },
    content: { total: first.content.total, missing: 0, outdated: 0 },
  };
  return [source, ...languages];
}

export interface GapWords {
  /** The English text of a key when the console has its catalog, else null. */
  english: (key: string) => string | null;
  /** A content kind's name in the reader's language. */
  kind: (kind: string) => string;
}

/** One language's missing strings and content behind its source. */
export function languageGaps(c: Coverage, words: GapWords): LanguageGaps {
  return {
    coverage: counts(c),
    strings: c.strings.problems
      .filter((p) => p.problem === 'missing')
      .map((p) => ({ key: p.key, english: words.english(p.key) })),
    content: c.content.gaps.map((g) => ({
      id: g.itemId ?? g.sourceItemId,
      key: g.key,
      kind: words.kind(g.kind),
      state: g.state,
    })),
  };
}
