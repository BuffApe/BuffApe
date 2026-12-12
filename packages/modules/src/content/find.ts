import type { EntityManager, FilterQuery, FindOptions, InferEntity } from '@buffcore/db';
import { ContentItem, ContentSet, ContentVersion } from './entities.ts';

/**
 * Content's rows for the packages that work with content (generation, consent): they
 * read them here and change them through content's actions (`createItem`, `saveDraft`, sets),
 * never through the entities (kernel contract §7). In SQL they join `CONTENT_SQL`.
 */

export type ItemRow = InferEntity<typeof ContentItem>;
export type VersionRow = InferEntity<typeof ContentVersion>;
export type SetRow = InferEntity<typeof ContentSet>;

/** What a read of one row may ask for: its order (the first row of several) and its fields. */
type OneOptions<T, F extends string> = Pick<FindOptions<T, never, F>, 'orderBy' | 'fields'>;

export const findItems = <F extends string = never>(
  em: EntityManager,
  where: FilterQuery<ItemRow>,
  options?: FindOptions<ItemRow, never, F>,
) => em.find(ContentItem, where, options);

export const findItem = <F extends string = never>(
  em: EntityManager,
  where: FilterQuery<ItemRow>,
  options?: OneOptions<ItemRow, F>,
) => em.findOne(ContentItem, where, options);

/** One item, or the database's not-found error. */
export const findItemOrFail = <F extends string = never>(
  em: EntityManager,
  where: FilterQuery<ItemRow>,
  options?: OneOptions<ItemRow, F>,
) => em.findOneOrFail(ContentItem, where, options);

export const countItems = (em: EntityManager, where: FilterQuery<ItemRow>) =>
  em.count(ContentItem, where);

export const findVersions = <F extends string = never>(
  em: EntityManager,
  where: FilterQuery<VersionRow>,
  options?: FindOptions<VersionRow, never, F>,
) => em.find(ContentVersion, where, options);

export const findVersion = <F extends string = never>(
  em: EntityManager,
  where: FilterQuery<VersionRow>,
  options?: OneOptions<VersionRow, F>,
) => em.findOne(ContentVersion, where, options);

/** One version, or the database's not-found error. */
export const findVersionOrFail = <F extends string = never>(
  em: EntityManager,
  where: FilterQuery<VersionRow>,
  options?: OneOptions<VersionRow, F>,
) => em.findOneOrFail(ContentVersion, where, options);

export const countVersions = (em: EntityManager, where: FilterQuery<VersionRow>) =>
  em.count(ContentVersion, where);

export const findSets = (em: EntityManager, where: FilterQuery<SetRow>) =>
  em.find(ContentSet, where);

export const findSet = (em: EntityManager, where: FilterQuery<SetRow>) =>
  em.findOne(ContentSet, where);

/** A version's QA result (and the checks its try ran), as generation's QA writes them. */
export async function setVersionQa(
  em: EntityManager,
  id: string,
  result: { qa: VersionRow['qa']; checks?: VersionRow['checks'] },
) {
  await em.nativeUpdate(ContentVersion, { id }, result);
}

/**
 * Content's rows as another package's SQL may join them (generation's run counts and QA report,
 * publish's pages and media): each a subquery with the columns it offers.
 */
export const CONTENT_SQL = {
  /** `id`, `kind`, `key`, `locale`, `source_item_id`, `live_version_id`, `draft_version_id`. */
  items:
    '(select id, kind, key, locale, source_item_id, live_version_id, draft_version_id from content_items)',
  /**
   * `id`, `item_id`, `set_id`, `run_id`, `version_no`, `state`, `content`, `checks`, `qa`,
   * `published_at`.
   */
  versions:
    '(select id, item_id, set_id, run_id, version_no, state, content, checks, qa, published_at from content_versions)',
} as const;
