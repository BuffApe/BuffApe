// Content › Translations (`content`): coverage per offered language for strings and content.
// Re-exported from `@buffcore/contracts/content`.
import { z } from 'zod';
import { zId, zLocale } from '../common.ts';
import { route } from '../route.ts';

/** What `ape i18n check` finds in a language's strings. */
export const STRING_PROBLEMS = ['missing', 'placeholders', 'invalid', 'unused'] as const;
export type StringProblemKind = (typeof STRING_PROBLEMS)[number];

export const StringProblem = z.object({
  /** The string's key, e.g. `identity.signIn.title`. */
  key: z.string(),
  problem: z.enum(STRING_PROBLEMS),
  /** For `placeholders`: the arguments the English message uses. */
  detail: z.string().optional(),
});
export type StringProblem = z.infer<typeof StringProblem>;

/** One language's strings against the English ones; the counts are exact, the list may be cut. */
export const StringCoverage = z.object({
  /** Strings in the English source. */
  total: z.number().int(),
  /** Keys the language lacks. */
  missing: z.number().int(),
  /** Translations whose placeholders differ from English, or that don't parse. */
  broken: z.number().int(),
  /** Keys the language has that English doesn't. */
  unused: z.number().int(),
  problems: z.array(StringProblem),
});
export type StringCoverage = z.infer<typeof StringCoverage>;

/** A published English item has no published variant, or its variant is outdated. */
export const CONTENT_GAPS = ['missing', 'outdated'] as const;
export type ContentGapState = (typeof CONTENT_GAPS)[number];

export const ContentKindCoverage = z.object({
  kind: z.string(),
  /** Published English items of the kind. */
  total: z.number().int(),
  missing: z.number().int(),
  outdated: z.number().int(),
});
export type ContentKindCoverage = z.infer<typeof ContentKindCoverage>;

export const ContentGap = z.object({
  kind: z.string(),
  key: z.string(),
  state: z.enum(CONTENT_GAPS),
  /** The English item. */
  sourceItemId: zId,
  /** The item in this language, if there is one: a draft not yet published, or an outdated variant. */
  itemId: zId.nullable(),
});
export type ContentGap = z.infer<typeof ContentGap>;

export const LanguageCoverage = z.object({
  locale: zLocale,
  strings: StringCoverage,
  content: z.object({
    kinds: z.array(ContentKindCoverage),
    /** Items that need work, by kind then key; the counts above are exact, this list may be cut. */
    gaps: z.array(ContentGap),
  }),
});
export type LanguageCoverage = z.infer<typeof LanguageCoverage>;

export const TranslationCoverage = z.object({
  /** The language everything is compared with. */
  source: zLocale,
  /** Each language the product offers but English. */
  languages: z.array(LanguageCoverage),
});
export type TranslationCoverage = z.infer<typeof TranslationCoverage>;

export const readTranslationCoverage = route({
  method: 'GET',
  path: '/v1/admin/content/translations',
  query: z.object({
    locale: zLocale.optional(),
    limit: z.coerce.number().int().min(0).max(1000).default(100),
  }),
  response: TranslationCoverage,
  roles: ['owner'],
  name: 'read_coverage',
  description:
    "How complete each language the product offers is, against English. Strings: the keys a language lacks, and those with broken placeholders (what `ape i18n check` finds). Content: for each kind, how many published English items have no published variant or an outdated one, and which. Counts are exact; `limit` (default 100, 0 for counts only) cuts each language's lists. `locale` gives one language (404 for English or a language the product doesn't offer).",
  closedBecause: "An operator's console action",
});
