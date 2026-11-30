import type { ContentDraftRow } from '@buffcore/contracts/content';
import { type Ctx, pageOf } from '@buffcore/server';

/**
 * Drafts that are in no set yet, newest first: the ones a set can take. An item has at most one
 * draft, and a draft leaves the `draft` state only when its set is published.
 */
export async function listFreeDrafts(
  ctx: Ctx,
  query: {
    kind?: string | undefined;
    locale?: string | undefined;
    cursor?: string | undefined;
    limit: number;
  },
): Promise<{ items: ContentDraftRow[]; nextCursor: string | null }> {
  const rows = await ctx.em.execute<
    {
      id: string;
      item_id: string;
      version_no: number;
      edited_by_hand: boolean;
      kind: string;
      key: string;
      locale: string;
    }[]
  >(
    `select v.id, v.item_id, v.version_no, v.edited_by_hand, i.kind, i.key, i.locale
     from content_versions v join content_items i on i.id = v.item_id
     where v.state = 'draft' and v.set_id is null
       ${query.kind ? 'and i.kind = ?' : ''}
       ${query.locale ? 'and i.locale = ?' : ''}
       ${query.cursor ? 'and v.id < ?' : ''}
     order by v.id desc
     limit ?`,
    [
      ...(query.kind ? [query.kind] : []),
      ...(query.locale ? [query.locale] : []),
      ...(query.cursor ? [query.cursor] : []),
      query.limit + 1,
    ],
  );
  const items = rows.map((r) => ({
    versionId: r.id,
    itemId: r.item_id,
    kind: r.kind,
    key: r.key,
    locale: r.locale,
    versionNo: r.version_no,
    editedByHand: r.edited_by_hand,
  }));
  return pageOf(items, query.limit, (draft) => draft.versionId);
}
