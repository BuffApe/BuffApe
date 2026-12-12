import type { ContentRecordDetail, RecordContent } from '@buffcore/contracts/content';
import { findVersion, findVersionOrFail } from '@buffcore/modules/content';
import { AppError, type Ctx, notFound } from '@buffcore/server';
import { ScheduleEntity } from '../records/entities.ts';
import { draftStale } from '../records/errors.ts';
import { revisionOf } from '../records/revision.ts';
import { getRecord } from '../records/status.ts';
import { lockRecord, updateRecord } from '../records/write.ts';
import { recordItem } from './versions.ts';

/** The draft a restore would replace, named so the person can confirm. */
export interface ReplacedDraft {
  versionId: string;
  versionNo: number;
  savedBy: string;
  savedAt: string;
  /** When it is scheduled to publish, or null: a restore drops that schedule. */
  publishAt: string | null;
}

/**
 * The record has a draft newer than the version being restored: restoring would replace it, so
 * it is refused until the caller confirms with `replaceDraft`. `details` names that draft.
 */
export const draftWouldBeReplaced = (draft: ReplacedDraft) =>
  new AppError(
    { code: 'draft_would_be_replaced', status: 409, messageKey: 'publish.errors.draftReplaced' },
    { ...draft },
  );

export interface RestoreInput {
  versionId: string;
  /** The draft's revision the caller saw (null with no draft): refused when a save came since. */
  revision: string | null;
  /** Confirms replacing the record's current draft, which a first try names. */
  replaceDraft?: boolean;
}

/**
 * Make an old version the record's draft again. History is never changed: the old version stays
 * as it was, and its content is saved as the draft through `updateRecord`, so the path it held is
 * held again (or refused as taken), its blocks are checked and upgraded to this release's
 * versions, the draft gets a new revision, and nothing is public until the draft publishes. All of
 * it runs under the record's lock: a draft saved since the caller read the record (its `revision`)
 * is refused as stale (`draft_stale`), and a newer draft is never replaced silently: without
 * `replaceDraft` the restore is refused, naming it and its schedule; with it, the schedule is
 * dropped, since it was for the replaced content. Restoring the draft itself changes nothing.
 */
export async function restoreVersion(
  ctx: Ctx,
  itemId: string,
  input: RestoreInput,
): Promise<ContentRecordDetail> {
  return ctx.em.transactional(async (em) => {
    await lockRecord(em, itemId);
    const item = await recordItem(ctx.app, em, itemId);
    const version = await findVersion(em, { id: input.versionId, itemId });
    if (!version) throw notFound();
    // Read under the lock: the draft and its revision no other save can change before ours.
    const draftId = item.draftVersionId as string | null;
    const revision = await revisionOf(em, item);
    if (revision !== input.revision) throw draftStale;
    if (draftId === version.id) return getRecord(ctx.app, em, itemId);
    if (draftId && !input.replaceDraft) {
      const draft = await findVersionOrFail(em, { id: draftId });
      const schedule = await em.findOne(ScheduleEntity, { itemId, versionId: draftId });
      throw draftWouldBeReplaced({
        publishAt: schedule?.publishAt.toISOString() ?? null,
        versionId: draft.id,
        versionNo: draft.versionNo,
        savedBy: draft.updatedBy ?? draft.createdBy,
        savedAt: (draft.updatedAt ?? draft.createdAt).toISOString(),
      });
    }
    const old = version.content as RecordContent;
    await updateRecord({ ...ctx, em }, itemId, {
      // Whole, so nothing of the draft it replaces stays (a summary the old version lacked, too).
      content: {
        title: old.title,
        path: old.path,
        summary: old.summary,
        fields: old.fields,
        body: old.body,
      },
      baseVersionId: draftId,
      // Read above, under the lock; the save drops the replaced draft's schedule.
      revision,
    });
    return getRecord(ctx.app, em, itemId);
  });
}
