import type { PublishRequestRow, RecordContent, RecordRequest } from '@buffcore/contracts/content';
import type { EntityManager } from '@buffcore/db';
import { findItemOrFail } from '@buffcore/modules/content';
import {
  inboxKinds,
  listItems,
  openItem,
  openItemAbout,
  updateDetail,
} from '@buffcore/modules/inbox';
import { type Contribution, type Ctx, pageOf } from '@buffcore/server';
import { noDraft } from '../records/errors.ts';
import { recordKindOf } from '../records/kinds.ts';
import { seenDraft } from '../records/revision.ts';
import { toRecord } from '../records/status.ts';
import { lockRecord } from '../records/write.ts';
import { PUBLISH_REQUEST, requestRef } from './request-ref.ts';

/**
 * "Ask an editor to publish": a writer's request becomes one open inbox item about the record,
 * which editors list (`list_requests`) and see on the record (`get_record`'s `requested`).
 * Publishing the record resolves it (`publishRecord`), deleting it too. A save after it leaves it
 * open: the editor publishes the revision they see. Asking again while one is open updates it
 * (who asked, when, the note), so there is never a second.
 */
export async function requestPublish(
  ctx: Ctx,
  itemId: string,
  input: { versionId: string; revision: string; note?: string | undefined },
): Promise<{ itemId: string; displayId: string }> {
  return ctx.em.transactional(async (em) => {
    const item = await lockRecord(em, itemId);
    recordKindOf(ctx.app, item.kind);
    if (!item.draftVersionId) throw noDraft;
    const draft = await seenDraft(em, item, input);
    const detail = {
      itemId,
      note: input.note ?? null,
      by: ctx.actor?.id ?? 'system',
      at: new Date().toISOString(),
    };
    const open = await openItemAbout({ em }, requestRef(itemId), PUBLISH_REQUEST);
    if (open) {
      await updateDetail({ em }, open.id, detail, PUBLISH_REQUEST);
      return { itemId: open.id, displayId: open.displayId };
    }
    const opened = await openItem(
      { ...ctx, em },
      {
        kind: PUBLISH_REQUEST,
        subject: ((draft as { content: unknown }).content as RecordContent).title,
        ref: requestRef(itemId),
        detail,
      },
    );
    return { itemId: opened.id, displayId: opened.displayId };
  });
}

type Detail = { itemId: string; note: string | null; by: string; at: string };

const toRequest = (detail: Detail): RecordRequest => ({
  note: detail.note,
  by: detail.by,
  at: detail.at,
});

/** The open request to publish this record, if any. */
export async function requestOf(em: EntityManager, itemId: string): Promise<RecordRequest | null> {
  const open = await openItemAbout({ em }, requestRef(itemId), PUBLISH_REQUEST);
  return open ? toRequest(open.detail as Detail) : null;
}

/** Open requests to publish, newest first, each with its record, note, who asked and when. */
export async function listRequests(
  ctx: Ctx,
  query: { cursor?: string | undefined; limit: number },
): Promise<{ items: PublishRequestRow[]; nextCursor: string | null }> {
  const rows = await listItems(
    ctx,
    { kind: PUBLISH_REQUEST, status: 'open', cursor: query.cursor, limit: query.limit },
    'newest',
  );
  const { items, nextCursor } = pageOf(rows, query.limit);
  const out: PublishRequestRow[] = [];
  for (const row of items) {
    const detail = row.detail as Detail;
    const item = await findItemOrFail(ctx.em, { id: detail.itemId });
    const record = await toRecord(ctx.em, item);
    out.push({ id: row.id, displayId: row.displayId, record, ...toRequest(detail) });
  }
  return { items: out, nextCursor };
}

/** The inbox kind: a request isn't about a person, so opening one is no audited read. */
export const requestKind: Contribution = inboxKinds.add({ [PUBLISH_REQUEST]: {} });
