import type { EntityManager } from '@buffcore/db';
import { ContentItem, ContentSet, ContentVersion } from './entities.ts';
import { itemInSet } from './errors.ts';

/**
 * Changes to content's rows for a package that keeps its own records on content items (publish):
 * each runs in the caller's transaction (`em`), so the caller's locks hold. Reads are in
 * `find.ts`; versioning stays with content's actions (`createItem`, `saveDraft`, sets).
 */

/** Mark an item as the translation of another (`sourceItemId`). */
export async function setSourceItem(
  em: EntityManager,
  itemId: string,
  sourceItemId: string,
): Promise<void> {
  await em.nativeUpdate(ContentItem, { id: itemId }, { sourceItemId });
}

/** Set states in which a set is still open: its drafts may yet be reviewed or published. */
const OPEN_SETS = ['drafting', 'qa', 'in_review'] as const;

/**
 * Delete an item and every version of it, rows only: no event, no audit line, no inbox change
 * (the caller's job). Its translations stay, no longer linked to it. Refused (`item_in_set`) while
 * any of its versions is in a set still open. The caller locks the item first (`lockItem`) and
 * removes its own rows about it.
 */
export async function deleteItem(em: EntityManager, itemId: string): Promise<void> {
  const inSets = await em.find(ContentVersion, { itemId, setId: { $ne: null } });
  const setIds = inSets.map((v) => v.setId as string);
  if (
    setIds.length &&
    (await em.count(ContentSet, { id: { $in: setIds }, state: { $in: OPEN_SETS } }))
  )
    throw itemInSet;
  await em.nativeUpdate(ContentItem, { sourceItemId: itemId }, { sourceItemId: null });
  await em.nativeDelete(ContentVersion, { itemId });
  await em.nativeDelete(ContentItem, { id: itemId });
}

/**
 * Share-lock every version until the transaction ends: saves wait, so a search of versions' text
 * (`CONTENT_SQL.versions`) sees every reference and none is added meanwhile.
 */
export async function lockVersions(em: EntityManager): Promise<void> {
  await em.execute('lock table content_versions in share mode');
}
