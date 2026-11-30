/**
 * Search on Postgres, no search service: names and IDs by trigram `ILIKE` (a `pg_trgm` index
 * makes it fast), words by full text in the language of the reader. The full-text part runs at
 * query time, so there is no stored vector to keep in step with the locale of each row.
 */

/** Postgres's built-in text-search configurations, by language subtag. */
const CONFIGS = new Map([
  ['ar', 'arabic'],
  ['hy', 'armenian'],
  ['eu', 'basque'],
  ['ca', 'catalan'],
  ['da', 'danish'],
  ['nl', 'dutch'],
  ['en', 'english'],
  ['et', 'estonian'],
  ['fi', 'finnish'],
  ['fr', 'french'],
  ['de', 'german'],
  ['el', 'greek'],
  ['hi', 'hindi'],
  ['hu', 'hungarian'],
  ['id', 'indonesian'],
  ['ga', 'irish'],
  ['it', 'italian'],
  ['lt', 'lithuanian'],
  ['ne', 'nepali'],
  ['nb', 'norwegian'],
  ['nn', 'norwegian'],
  ['no', 'norwegian'],
  ['pt', 'portuguese'],
  ['ro', 'romanian'],
  ['ru', 'russian'],
  ['sr', 'serbian'],
  ['es', 'spanish'],
  ['sv', 'swedish'],
  ['ta', 'tamil'],
  ['tr', 'turkish'],
  ['yi', 'yiddish'],
]);

/** The text-search configuration for a BCP 47 locale (`es-US` → `spanish`); `simple` when Postgres has none. */
export function searchConfig(locale: string): string {
  const language = locale.toLowerCase().split(/[-_]/)[0] ?? '';
  return CONFIGS.get(language) ?? 'simple';
}

/** A SQL condition with `?` placeholders and the values for them, in order. */
export interface TextMatch {
  sql: string;
  params: string[];
}

const COLUMN = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/i;

/**
 * The condition that matches `q`:
 * - `columns` (names, emails, IDs): a case-insensitive substring of any of them. Indexed by
 *   `pg_trgm` where a table has a trigram index, so keep it to these.
 * - `words` (free text such as titles): the words of `q` (web-search syntax: quotes, `-`, `or`)
 *   anywhere in them, with word forms of `locale`'s language. Never uses an index.
 *
 * Either one matches. An empty `q` matches everything. Column lists are names in your code
 * (`u.name`), never user input.
 *
 * ```ts
 * const m = matchText({ columns: ['u.name', 'u.email'], words: ['u.bio'], q, locale: ctx.locale });
 * await em.execute(`select u.id from users u where ${m.sql}`, m.params);
 * ```
 */
export function matchText(input: {
  columns: readonly string[];
  words?: readonly string[];
  q: string;
  /** The reader's language, for the word forms of `words`; without it, words match as typed. */
  locale?: string;
}): TextMatch {
  const { columns, words = [], locale = '' } = input;
  const q = input.q.trim();
  if (columns.length + words.length === 0 || [...columns, ...words].some((c) => !COLUMN.test(c)))
    throw new Error('matchText: columns must be column names like "u.name"');
  if (!q) return { sql: 'true', params: [] };
  const config = searchConfig(locale);
  const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
  const parts = [
    // `::text` so citext columns (emails) use the same trigram index as text.
    ...columns.map((c) => `${c}::text ilike ?`),
    ...(words.length
      ? [
          `to_tsvector('${config}', concat_ws(' ', ${words.join(', ')})) @@ websearch_to_tsquery('${config}', ?)`,
        ]
      : []),
  ];
  return {
    sql: `(${parts.join(' or ')})`,
    params: [...columns.map(() => like), ...(words.length ? [q] : [])],
  };
}
