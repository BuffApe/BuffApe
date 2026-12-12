import type {
  ContentRecord,
  ContentRecordDetail,
  RecordContent,
  RecordWithRequest,
} from '@buffcore/contracts/content';
import {
  countVersions,
  deleteItem,
  findItem,
  findItems,
  findVersionOrFail,
  rollBackSet,
} from '@buffcore/modules/content';
import { resolveByRef } from '@buffcore/modules/inbox';
import { AppError, type Ctx, pageOf } from '@buffcore/server';
import { changingPages } from '../cache/purge.ts';
import { recordTags } from '../cache/tags.ts';
import { PathEntity, RedirectEntity, RevisionEntity, ScheduleEntity } from '../records/entities.ts';
import { notLive } from '../records/errors.ts';
import { recordKindOf, recordKinds } from '../records/kinds.ts';
import { endRedirect, holdPaths, leaveRedirect } from '../records/paths.ts';
import { getRecord, heldPaths, toRecord } from '../records/status.ts';
import { lockRecord } from '../records/write.ts';
import { recordEvent } from '../seams/events.ts';
import { requestOf } from './request.ts';
import { requestRef } from './request-ref.ts';

/**
 * The record actions `records/` doesn't already have: listing, reading one, rolling back and
 * deleting. Each checks the item is a record, so these doors never reach other content.
 */

/** Rolling back a record that was taken down: publish it first, so nothing taken down comes back. */
export const takenDown = new AppError({
  code: 'taken_down',
  status: 409,
  messageKey: 'publish.errors.takenDown',
});

/** Deleting asks for the record's path, and this one isn't it. */
export const pathMismatch = new AppError({
  code: 'path_mismatch',
  status: 409,
  messageKey: 'publish.errors.pathMismatch',
});

/** Records, newest first: of one kind, or of every record kind; in one language, or in all. */
export async function listRecords(
  ctx: Ctx,
  query: {
    kind?: string | undefined;
    locale?: string | undefined;
    cursor?: string | undefined;
    limit: number;
  },
): Promise<{ items: ContentRecord[]; nextCursor: string | null }> {
  const kinds = query.kind
    ? [recordKindOf(ctx.app, query.kind).kind]
    : [...recordKinds.entries(ctx.app).keys()];
  const rows = await findItems(
    ctx.em,
    {
      kind: { $in: kinds },
      ...(query.locale ? { locale: query.locale } : {}),
      ...(query.cursor ? { id: { $lt: query.cursor } } : {}),
    },
    { orderBy: { id: 'desc' }, limit: query.limit + 1 },
  );
  const { items, nextCursor } = pageOf(rows, query.limit);
  const records: ContentRecord[] = [];
  for (const item of items) records.push(await toRecord(ctx.em, item));
  return { items: records, nextCursor };
}

/**
 * One record with its open request to publish, if any; refused when the item isn't a record
 * (other content has its own doors).
 */
export async function readRecord(ctx: Ctx, itemId: string): Promise<RecordWithRequest> {
  const item = await findItem(ctx.em, { id: itemId }, { fields: ['kind'] });
  if (item) recordKindOf(ctx.app, item.kind);
  const record = await getRecord(ctx.app, ctx.em, itemId);
  return { ...record, requested: await requestOf(ctx.em, itemId) };
}

const pathOf = (version: { content: unknown }) => (version.content as RecordContent).path;

/**
 * Put back the version live before the current one, with content's roll back of the set that
 * published it; a record whose first version is rolled back goes down. A record taken down is
 * refused (`taken_down`): publish it first. A path the rollback moves
 * the record away from leaves a redirect, as a publish's move does.
 */
export async function rollBackRecord(ctx: Ctx, itemId: string): Promise<ContentRecordDetail> {
  return changingPages(ctx, async (em, changed) => {
    const item = await lockRecord(em, itemId);
    changed(recordTags(item));
    recordKindOf(ctx.app, item.kind);
    if (!item.liveVersionId) {
      const wasLive = await countVersions(em, { itemId, publishedAt: { $ne: null } });
      throw wasLive ? takenDown : notLive;
    }
    const live = await findVersionOrFail(em, { id: item.liveVersionId });
    if (!live.setId) throw notLive;
    await rollBackSet({ ...ctx, em }, live.setId);
    await em.refresh(item);
    await recordEvent({ ...ctx, em }, 'content_rolled_back', itemId, {
      set: live.setId,
      ...(item.liveVersionId ? { restored: item.liveVersionId } : {}),
    });
    if (item.liveVersionId) {
      const restored = await findVersionOrFail(em, { id: item.liveVersionId });
      const [from, to] = [pathOf(live), pathOf(restored)];
      if (from !== to) await leaveRedirect(em, itemId, item.locale, from);
      await endRedirect(em, item.locale, to);
    }
    await holdPaths(em, itemId, item.locale, await heldPaths(em, item));
    return getRecord(ctx.app, em, itemId);
  });
}

/**
 * Delete a record and every version of it, its paths, redirects and schedule: its path is free
 * again. The caller confirms with the record's path. Its translations stay, no longer linked.
 */
export async function deleteRecord(
  ctx: Ctx,
  itemId: string,
  input: { confirmPath: string },
): Promise<{ ok: true }> {
  await changingPages(ctx, async (em, changed) => {
    const item = await lockRecord(em, itemId);
    changed(recordTags(item));
    recordKindOf(ctx.app, item.kind);
    if ((await toRecord(em, item)).path !== input.confirmPath) throw pathMismatch;
    const published = await countVersions(em, { itemId, publishedAt: { $ne: null } });
    await recordEvent({ ...ctx, em }, 'content_deleted', itemId, {
      first_published: published > 0,
    });
    await em.nativeDelete(ScheduleEntity, { itemId });
    await em.nativeDelete(RevisionEntity, { itemId });
    await em.nativeDelete(PathEntity, { itemId });
    await em.nativeDelete(RedirectEntity, { itemId });
    await deleteItem(em, itemId);
    await resolveByRef({ ...ctx, em }, requestRef(itemId), 'deleted');
  });
  return { ok: true };
}
