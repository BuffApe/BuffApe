import type {
  ContentItem as ItemView,
  ContentSet as SetView,
  ContentVersionRow as VersionRowView,
  ContentVersion as VersionView,
} from '@buffcore/contracts/content';
import type { EntityManager, InferEntity } from '@buffcore/db';
import { type Ctx, notFound } from '@buffcore/server';
import { ContentItem, ContentSet, type ContentVersion } from './entities.ts';

/** Rows as the API shows them, and the small helpers every content action shares. */

type ItemEntity = InferEntity<typeof ContentItem>;
type VersionEntity = InferEntity<typeof ContentVersion>;
type SetEntity = InferEntity<typeof ContentSet>;

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

export const toItem = (i: ItemEntity): ItemView => ({
  id: i.id,
  kind: i.kind,
  key: i.key,
  locale: i.locale,
  sourceItemId: i.sourceItemId ?? null,
  liveVersionId: i.liveVersionId ?? null,
  draftVersionId: i.draftVersionId ?? null,
});

export const toVersionRow = (v: VersionEntity): VersionRowView => ({
  id: v.id,
  itemId: v.itemId,
  versionNo: v.versionNo,
  state: v.state,
  setId: v.setId ?? null,
  sourceVersionId: v.sourceVersionId ?? null,
  editedByHand: v.editedByHand,
  checks: v.checks,
  runId: v.runId ?? null,
  qa: v.qa ?? null,
  createdBy: v.createdBy,
  createdAt: v.createdAt.toISOString(),
  publishedAt: iso(v.publishedAt),
});

export const toVersion = (v: VersionEntity): VersionView => ({
  ...toVersionRow(v),
  content: v.content,
});

export const toSet = (s: SetEntity): SetView => ({
  id: s.id,
  displayId: s.displayId,
  kind: s.kind,
  title: s.title,
  locale: s.locale ?? null,
  state: s.state,
  note: s.note ?? null,
  approvedBy: s.approvedBy ?? null,
  approvedAt: iso(s.approvedAt),
  publishedAt: iso(s.publishedAt),
  createdBy: s.createdBy,
  createdAt: s.createdAt.toISOString(),
});

/** Who acted, as the rows record it. */
export const actorId = (ctx: Ctx) => ctx.actor?.id ?? 'system';

/** The inbox ref of a set's review item. */
export const setRef = (setId: string) => `content_set:${setId}`;

/** Lock a row until the transaction ends, so actions on one set (or one item's draft) run one at a time. */
async function lockRow(em: EntityManager, table: 'content_sets' | 'content_items', id: string) {
  await em.execute(`select id from ${table} where id = ? for update`, [id]);
}

export async function lockSet(em: EntityManager, setId: string): Promise<SetEntity> {
  await lockRow(em, 'content_sets', setId);
  const set = await em.findOne(ContentSet, { id: setId });
  if (!set) throw notFound();
  return set;
}

export async function lockItem(em: EntityManager, itemId: string): Promise<ItemEntity> {
  await lockRow(em, 'content_items', itemId);
  const item = await em.findOne(ContentItem, { id: itemId });
  if (!item) throw notFound();
  return item;
}
