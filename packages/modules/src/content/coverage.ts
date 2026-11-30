import {
  type ContentGap,
  type ContentKindCoverage,
  type LanguageCoverage,
  readTranslationCoverage,
  type StringCoverage,
  type TranslationCoverage,
} from '@buffcore/contracts/content';
import type { EntityManager, InferEntity } from '@buffcore/db';
import { checkStrings, type Messages, SOURCE_LOCALE } from '@buffcore/i18n';
import { type App, type Ctx, handle, notFound } from '@buffcore/server';
import { ContentItem } from './entities.ts';
import { CATALOG_KIND } from './kinds.ts';
import { outdatedIds } from './variants.ts';

/**
 * Content › Translations: how complete each language the product offers is, against English.
 * Strings are counted by `checkStrings`, the function `ape i18n check` calls, over the
 * catalogs this app serves. Content is the published English items: one has a gap in a language
 * when no variant there is published (`missing`, a draft not yet published included) or its
 * variant was made from an older version of the source (`outdated`, the Items list's own rule).
 * Items match by the exact language tag. The `catalog` kind (strings `ape i18n translate` works
 * on) is left out of content: strings are counted once, from the catalog files that ship.
 */

type Item = InferEntity<typeof ContentItem>;

/** The catalogs this app serves, merged per language: BuffCore's core, the modules', the product's. */
const servedCatalogs = (app: App): Record<string, Messages> =>
  Object.fromEntries(
    app.i18n.locales.map((locale) => [
      locale,
      (app.i18n.instance.getResourceBundle(locale, 'translation') ?? {}) as Messages,
    ]),
  );

/** Each offered language's strings, its lists cut to `limit`. */
function stringsCoverage(app: App, limit: number): { locale: string; strings: StringCoverage }[] {
  const { total, locales, problems } = checkStrings(servedCatalogs(app), app.product.locales);
  return locales.map((locale) => {
    const mine = problems.filter((p) => p.locale === locale);
    const count = (...kinds: string[]) => mine.filter((p) => kinds.includes(p.kind)).length;
    return {
      locale,
      strings: {
        total,
        missing: count('missing'),
        broken: count('placeholders', 'invalid'),
        unused: count('unused'),
        problems: mine.slice(0, limit).map(({ key, kind, detail }) => ({
          key,
          problem: kind,
          ...(detail ? { detail } : {}),
        })),
      },
    };
  });
}

const slot = (item: { kind: string; key: string }) => `${item.kind}\u0000${item.key}`;

/** The Items list's outdated rule, a slice at a time so a long list never overruns a query. */
async function outdatedAmong(em: EntityManager, items: Item[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let from = 0; from < items.length; from += 2000)
    for (const id of await outdatedIds(em, items.slice(from, from + 2000))) found.add(id);
  return found;
}

interface ContentData {
  /** Published English items, by kind then key. */
  sources: { id: string; kind: string; key: string }[];
  /** Items in the offered languages: language, then kind and key. */
  theirs: Map<string, Map<string, Item>>;
  outdated: Set<string>;
}

async function loadContent(em: EntityManager, locales: string[]): Promise<ContentData> {
  const sources = await em.find(
    ContentItem,
    {
      kind: { $ne: CATALOG_KIND },
      locale: SOURCE_LOCALE,
      sourceItemId: null,
      liveVersionId: { $ne: null },
    },
    { fields: ['kind', 'key'] },
  );
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  sources.sort((a, b) => compare(a.kind, b.kind) || compare(a.key, b.key));
  const items = await em.find(ContentItem, {
    kind: { $ne: CATALOG_KIND },
    locale: { $in: locales },
  });
  const theirs = new Map<string, Map<string, Item>>(locales.map((l) => [l, new Map()]));
  for (const item of items) theirs.get(item.locale)?.set(slot(item), item);
  const outdated = await outdatedAmong(
    em,
    items.filter((i) => i.liveVersionId && i.sourceItemId),
  );
  return { sources, theirs, outdated };
}

/** One language's content: counts per kind, and the items with a gap (cut to `limit`). */
function contentFor(data: ContentData, locale: string, limit: number): LanguageCoverage['content'] {
  const kinds = new Map<string, ContentKindCoverage>();
  const gaps: ContentGap[] = [];
  for (const source of data.sources) {
    const row = kinds.get(source.kind) ?? { kind: source.kind, total: 0, missing: 0, outdated: 0 };
    kinds.set(source.kind, row);
    row.total++;
    const item = data.theirs.get(locale)?.get(slot(source));
    const state = !item?.liveVersionId ? 'missing' : data.outdated.has(item.id) ? 'outdated' : null;
    if (!state) continue;
    row[state]++;
    gaps.push({
      kind: source.kind,
      key: source.key,
      state,
      sourceItemId: source.id,
      itemId: item?.id ?? null,
    });
  }
  return { kinds: [...kinds.values()], gaps: gaps.slice(0, limit) };
}

/** Every offered language but English, or the one asked for (not found if it isn't one). */
export async function translationCoverage(
  ctx: Pick<Ctx, 'app' | 'em'>,
  query: { locale?: string | undefined; limit: number },
): Promise<TranslationCoverage> {
  const languages = stringsCoverage(ctx.app, query.limit).filter(
    (l) => !query.locale || l.locale === query.locale,
  );
  if (query.locale && languages.length === 0) throw notFound();
  const data = languages.length
    ? await loadContent(
        ctx.em,
        languages.map((l) => l.locale),
      )
    : null;
  return {
    source: SOURCE_LOCALE,
    languages: languages.map((l) => ({
      ...l,
      content: data ? contentFor(data, l.locale, query.limit) : { kinds: [], gaps: [] },
    })),
  };
}

/** The route, for the content module's manifest: the Owner's, not offered to machines. */
export const coverageRoutes = [
  handle(readTranslationCoverage, ({ query }, ctx) => translationCoverage(ctx, query)),
];
