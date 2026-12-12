import {
  type ContentRecordDetail,
  type CreateRecordBody,
  RECORD_SUBJECT,
  type RecordContent,
  type UpdateRecordBody,
} from '@buffcore/contracts/content';
import type { EntityManager } from '@buffcore/db';
import {
  createItem,
  findVersion,
  lockItem,
  saveDraft,
  setSourceItem,
} from '@buffcore/modules/content';
import { emit } from '@buffcore/modules/events';
import type { Ctx } from '@buffcore/server';
import type { z } from 'zod';
import { savedBody } from '../blocks/check.ts';
import { clearSchedule } from '../seams/events.ts';
import { recordKindOf } from './kinds.ts';
import { holdPaths, keyFor } from './paths.ts';
import { seenDraft, stampRevision } from './revision.ts';
import { getRecord, heldPaths } from './status.ts';

/**
 * Writing a record's draft: content's `createItem` and `saveDraft` do the versioning and check
 * the content against the kind's schema (fields added through the seam included); this adds the
 * path a draft holds, in the same transaction. The body's blocks are checked first and saved at
 * their current versions (`savedBody`); a save that upgraded any emits `content_blocks_upgraded`
 * in its transaction. That is how a body stored by an earlier release is upgraded: on its save,
 * never in bulk at a deploy.
 */

/** Say that a save stored a record's body with blocks an upgrade changed, of how many. */
async function upgraded(
  ctx: Ctx,
  item: { id: string; draftVersionId?: string | null },
  saved: { body: unknown; upgraded: number },
): Promise<void> {
  if (!saved.upgraded) return;
  await emit(ctx, 'content_blocks_upgraded', {
    subject: { type: RECORD_SUBJECT, id: item.id },
    props: {
      version: item.draftVersionId as string,
      upgraded: saved.upgraded,
      blocks: Array.isArray(saved.body) ? saved.body.length : 0,
    },
  });
}

export type CreateRecordInput = z.infer<typeof CreateRecordBody>;
export type UpdateRecordInput = z.infer<typeof UpdateRecordBody>;

/** The item, locked for this transaction, so two writes to one record take turns. */
export const lockRecord = (em: EntityManager, itemId: string) => lockItem(em, itemId);

/** A new record and its first draft, holding its path; nothing is public until it publishes. */
export async function createRecord(
  ctx: Ctx,
  input: CreateRecordInput,
): Promise<ContentRecordDetail> {
  const kind = recordKindOf(ctx.app, input.kind);
  const saved = savedBody(ctx.app, input.content.body, kind.blocks);
  return ctx.em.transactional(async (em) => {
    const inTx = { ...ctx, em };
    const key = input.key ?? (await keyFor(em, input.kind, input.locale, input.content.path));
    const made = await createItem(inTx, {
      kind: input.kind,
      key,
      locale: input.locale,
      content: { ...input.content, body: saved.body },
    });
    await upgraded(inTx, made, saved);
    if (input.sourceItemId) {
      await setSourceItem(em, made.id, input.sourceItemId);
    }
    await holdPaths(em, made.id, input.locale, [input.content.path]);
    await stampRevision(em, made.id, made.draftVersionId as string);
    return getRecord(ctx.app, em, made.id);
  });
}

/**
 * Replace the record's draft, or start one from its live version. What `content` leaves out is
 * kept from the version it starts from (its draft, its live version, or its newest); `fields` and
 * `body` are whole. Refused (`draft_stale`) when the draft and revision the editor opened
 * (`baseVersionId`, `revision`) are no longer the record's: someone saved since. A save cancels
 * the draft's schedule, which was for the text before it.
 */
export async function updateRecord(
  ctx: Ctx,
  itemId: string,
  input: UpdateRecordInput,
): Promise<ContentRecordDetail> {
  return ctx.em.transactional(async (em) => {
    const item = await lockRecord(em, itemId);
    const kind = recordKindOf(ctx.app, item.kind);
    await seenDraft(em, item, {
      versionId: input.baseVersionId,
      revision: input.revision,
    });
    // The draft, else the live version, else (taken down) the newest version.
    const fromId = item.draftVersionId ?? item.liveVersionId;
    const from = await findVersion(em, fromId ? { id: fromId } : { itemId }, {
      orderBy: { versionNo: 'desc' },
    });
    const merged = { ...(from?.content as RecordContent | undefined), ...input.content };
    const saved = savedBody(ctx.app, merged.body, kind.blocks);
    await saveDraft({ ...ctx, em }, itemId, { ...merged, body: saved.body });
    await em.refresh(item);
    await stampRevision(em, itemId, item.draftVersionId as string);
    await upgraded({ ...ctx, em }, item, saved);
    // A schedule was for the text the editor saw: a save cancels it (`content_scheduled`,
    // `cleared`), and an editor schedules again.
    await clearSchedule({ ...ctx, em }, itemId);
    await holdPaths(em, itemId, item.locale, await heldPaths(em, item));
    return getRecord(ctx.app, em, itemId);
  });
}
