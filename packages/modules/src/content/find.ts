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

export const findItems = <F extends string = never>(
  em: EntityManager,
  where: FilterQuery<ItemRow>,
  options?: FindOptions<ItemRow, never, F>,
) => em.find(ContentItem, where, options);

export const findItem = (em: EntityManager, where: FilterQuery<ItemRow>) =>
  em.findOne(ContentItem, where);

export const findVersions = <F extends string = never>(
  em: EntityManager,
  where: FilterQuery<VersionRow>,
  options?: FindOptions<VersionRow, never, F>,
) => em.find(ContentVersion, where, options);

export const findVersion = (em: EntityManager, where: FilterQuery<VersionRow>) =>
  em.findOne(ContentVersion, where);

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
 * Content's rows as another package's SQL may join them (generation's run counts and QA report):
 * each a subquery with the columns it offers.
 */
export const CONTENT_SQL = {
  /** `id`, `kind`, `key`, `locale`, `live_version_id`. */
  items: '(select id, kind, key, locale, live_version_id from content_items)',
  /** `id`, `item_id`, `set_id`, `run_id`, `version_no`, `content`, `checks`, `qa`. */
  versions:
    '(select id, item_id, set_id, run_id, version_no, content, checks, qa from content_versions)',
} as const;
