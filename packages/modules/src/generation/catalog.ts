import type { GenerationRun as RunView } from '@buffcore/contracts/generation';
import { type Messages, SOURCE_LOCALE } from '@buffcore/i18n';
import type { Ctx } from '@buffcore/server';
import {
  addVersion,
  CATALOG_KIND,
  createItem,
  createSet,
  findItems,
  findVersions,
  type ItemRow as Item,
  outdatedIds,
  publishSet,
  saveDraft,
  submitSet,
} from '../content/index.ts';
import { itemKeys } from './catalog-checks.ts';
import { getRun } from './runs.ts';
import { startTranslationRun } from './translate.ts';

/**
 * Catalog translation (`ape i18n translate` and `pull`, development only): an app's strings as
 * `catalog` items. The English strings are the source; a translation run drafts a language's
 * missing and changed strings, its set goes to review, and only a published (approved) string
 * is pulled into the catalog files.
 */

const textOf = (content: unknown) => String((content as { text?: unknown })?.text ?? '');

/** These items' current content (their live version's), by item ID. */
async function liveTexts(ctx: Ctx, items: Item[]): Promise<Map<string, string>> {
  const ids = items.flatMap((i) => (i.liveVersionId ? [i.liveVersionId] : []));
  const versions = ids.length ? await findVersions(ctx.em, { id: { $in: ids } }) : [];
  const byVersion = new Map(versions.map((v) => [v.id, textOf(v.content)]));
  return new Map(items.map((i) => [i.id, byVersion.get(i.liveVersionId ?? '') ?? '']));
}

/**
 * Make the English items say what the English catalogs say: a new or changed string gets a draft,
 * and those drafts are published together at once. They are the source, reviewed with the code;
 * their translations are what a person approves.
 */
async function syncEnglish(ctx: Ctx, english: Map<string, string>): Promise<void> {
  const items = await findItems(ctx.em, {
    kind: CATALOG_KIND,
    locale: SOURCE_LOCALE,
    key: { $in: [...english.keys()] },
  });
  const live = await liveTexts(ctx, items);
  const byKey = new Map(items.map((i) => [i.key, i]));
  const drafts: string[] = [];
  for (const [key, text] of english) {
    const item = byKey.get(key);
    if (!item) {
      const created = await createItem(ctx, {
        kind: CATALOG_KIND,
        key,
        locale: SOURCE_LOCALE,
        content: { text },
      });
      drafts.push(created.versions[0]?.id ?? '');
    } else if (live.get(item.id) !== text) {
      drafts.push((await saveDraft(ctx, item.id, { text })).id);
    }
  }
  if (!drafts.length) return;
  const set = await createSet(ctx, { kind: CATALOG_KIND, title: 'English strings' });
  for (const id of drafts) await addVersion(ctx, set.id, id);
  await submitSet(ctx, set.id);
  await publishSet(ctx, set.id);
}

/** What `translateCatalog` did: the run it started, and the strings it left, by message key. */
export interface CatalogTranslation {
  run: RunView | null;
  /** Drafted already, in a set waiting for review (or a set that is being drafted). */
  waiting: string[];
  /** Approved but not yet in the catalog file: `pull` writes them. */
  approved: string[];
  /** Keys that can't be item keys (too long, or meeting another on one item key). */
  unfit: string[];
}

/** Sorts the strings wanted into what is left as it is and what is drafted (`todo`, item keys). */
async function sortWanted(
  ctx: Ctx,
  theirs: Map<string, Item>,
  wanted: [string, string][],
  missing: Set<string>,
): Promise<{ todo: string[]; waiting: string[]; approved: string[] }> {
  const outdated = await outdatedIds(ctx.em, [...theirs.values()]);
  const drafts = await findVersions(ctx.em, {
    id: { $in: [...theirs.values()].flatMap((t) => t.draftVersionId ?? []) },
    setId: { $ne: null },
  });
  const inSet = new Set(drafts.map((d) => d.itemId));
  const sorted = { todo: [] as string[], waiting: [] as string[], approved: [] as string[] };
  for (const [key, messageKey] of wanted) {
    const item = theirs.get(key);
    if (item && inSet.has(item.id)) sorted.waiting.push(messageKey);
    else if (item?.liveVersionId && !outdated.has(item.id)) {
      if (missing.has(messageKey)) sorted.approved.push(messageKey);
    } else sorted.todo.push(key);
  }
  return sorted;
}

/**
 * Draft a language's missing strings and those whose English changed since they were drafted:
 * the English items are brought up to date, then one translation run drafts the rest into a new
 * set titled `title`, which goes to review. `english` is the merged English catalog; `missing`
 * the keys the language's catalogs lack (`checkStrings`).
 */
export async function translateCatalog(
  caller: Ctx,
  input: { locale: string; english: Messages; missing: readonly string[]; title: string },
): Promise<CatalogTranslation> {
  // Rows are read afresh: publishing moves them in SQL, past any entity a caller holds.
  const fresh = () => ({ ...caller, em: caller.em.fork() });
  const { keys, unfit } = itemKeys(Object.keys(input.english));
  const mine = await findItems(fresh().em, { kind: CATALOG_KIND, locale: input.locale });
  const theirs = new Map(mine.map((t) => [t.key, t]));
  const missing = new Set(input.missing);
  const wanted = [...keys].filter(([key, m]) => missing.has(m) || theirs.has(key));
  await syncEnglish(fresh(), new Map(wanted.map(([key, m]) => [key, input.english[m] ?? ''])));
  const ctx = fresh();
  const { todo, ...left } = await sortWanted(ctx, theirs, wanted, missing);
  if (!todo.length) return { run: null, ...left, unfit };
  const sources = await findItems(
    ctx.em,
    { kind: CATALOG_KIND, locale: SOURCE_LOCALE, key: { $in: todo } },
    { orderBy: { key: 'asc' } },
  );
  const live = await liveTexts(ctx, sources);
  const items = sources.map((s) => ({ key: s.key, content: { text: live.get(s.id) ?? '' } }));
  const source = { setKind: CATALOG_KIND, kind: CATALOG_KIND, from: SOURCE_LOCALE, items };
  const run = await startTranslationRun(ctx, source, { locale: input.locale, title: input.title });
  return { run, ...left, unfit };
}

/** One approved string: its live text, and the texts approved before it (newest first). */
export interface ApprovedString {
  /** The item key (`itemKeyOf` of its message key). */
  key: string;
  text: string;
  earlier: string[];
}

/** A language's approved strings: its `catalog` items with a live version. */
export async function approvedStrings(caller: Ctx, locale: string): Promise<ApprovedString[]> {
  const ctx = { ...caller, em: caller.em.fork() };
  const items = await findItems(
    ctx.em,
    { kind: CATALOG_KIND, locale, liveVersionId: { $ne: null } },
    { orderBy: { key: 'asc' } },
  );
  if (!items.length) return [];
  const versions = await findVersions(
    ctx.em,
    { itemId: { $in: items.map((i) => i.id) }, state: { $in: ['published', 'previous'] } },
    { orderBy: { versionNo: 'desc' } },
  );
  return items.map((item) => {
    const mine = versions.filter((v) => v.itemId === item.id);
    return {
      key: item.key,
      text: textOf(mine.find((v) => v.id === item.liveVersionId)?.content),
      earlier: mine.filter((v) => v.id !== item.liveVersionId).map((v) => textOf(v.content)),
    };
  });
}

/** A run as it is now, read afresh (the waiting command asks again until it ends). */
export async function runNow(ctx: Ctx, runId: string): Promise<RunView> {
  return getRun({ ...ctx, em: ctx.em.fork() }, runId);
}
