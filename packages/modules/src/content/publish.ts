import type { ContentSet as SetView } from '@buffcore/contracts/content';
import type { Ctx } from '@buffcore/server';
import { resolveByRef } from '../inbox/index.ts';
import { ContentItem, ContentVersion } from './entities.ts';
import { itemNotLive, requireState, rollBackStale, setEmpty } from './errors.ts';
import { actorId, lockItem, lockSet, setRef, toSet } from './rows.ts';

/**
 * Publishing and rolling back a set, each in one transaction that starts by locking the set's
 * row, so two clicks can't both succeed. Items' pointers move first, then versions' states.
 */

/**
 * Approve a set in review and publish it: every draft in it goes live, each item's old live
 * version becomes `previous`, the set records who approved it and when, and its review item
 * in the inbox resolves.
 */
export async function publishSet(ctx: Ctx, setId: string): Promise<SetView> {
  return ctx.em.transactional(async (em) => {
    const set = await lockSet(em, setId);
    requireState(set, 'in_review');
    const versions = await em.find(ContentVersion, { setId }, { fields: ['itemId'] });
    if (!versions.length) throw setEmpty;
    const now = new Date();
    await em.execute(
      `update content_items i set live_version_id = v.id, draft_version_id = null
       from content_versions v where v.set_id = ? and v.item_id = i.id`,
      [setId],
    );
    await em.nativeUpdate(
      ContentVersion,
      { itemId: { $in: versions.map((v) => v.itemId) }, state: 'published' },
      { state: 'previous' },
    );
    await em.nativeUpdate(ContentVersion, { setId }, { state: 'published', publishedAt: now });
    em.assign(set, {
      state: 'published',
      approvedBy: actorId(ctx),
      approvedAt: now,
      publishedAt: now,
    });
    await em.flush();
    await resolveByRef({ ...ctx, em }, setRef(setId), 'published');
    return toSet(set);
  });
}

/**
 * Put back what was live before the set: for each of its versions, the item's newest older
 * version whose set is still published (none when the set published the item's first version).
 * Allowed only while every version of the set is still the live one; the check is part of each
 * item's update, so a publish running at the same time can't slip in between.
 */
export async function rollBackSet(ctx: Ctx, setId: string): Promise<SetView> {
  return ctx.em.transactional(async (em) => {
    const set = await lockSet(em, setId);
    requireState(set, 'published');
    const moves = await em.execute<
      { item_id: string; version_id: string; restore_id: string | null }[]
    >(
      `select mine.item_id, mine.id as version_id,
         (select v.id from content_versions v join content_sets s on s.id = v.set_id
          where v.item_id = mine.item_id and v.version_no < mine.version_no and s.state = 'published'
          order by v.version_no desc limit 1) as restore_id
       from content_versions mine where mine.set_id = ?`,
      [setId],
    );
    for (const move of moves) {
      const moved = await em.nativeUpdate(
        ContentItem,
        { id: move.item_id, liveVersionId: move.version_id },
        { liveVersionId: move.restore_id },
      );
      if (!moved) throw rollBackStale;
    }
    await em.nativeUpdate(ContentVersion, { setId }, { state: 'previous' });
    const restored = moves.flatMap((m) => (m.restore_id ? [m.restore_id] : []));
    if (restored.length)
      await em.nativeUpdate(ContentVersion, { id: { $in: restored } }, { state: 'published' });
    set.state = 'rolled_back';
    await em.flush();
    return toSet(set);
  });
}

/**
 * Take an item down: it has no live version until a set publishes it again, and the version that
 * was live becomes `previous`. Its draft, if any, stays as it is.
 */
export async function unpublishItem(ctx: Ctx, itemId: string): Promise<void> {
  await ctx.em.transactional(async (em) => {
    const item = await lockItem(em, itemId);
    if (!item.liveVersionId) throw itemNotLive;
    await em.nativeUpdate(ContentVersion, { id: item.liveVersionId }, { state: 'previous' });
    item.liveVersionId = null;
    await em.flush();
  });
}
