import type { ContentRecordDetail, RecordContent } from '@buffcore/contracts/content';
import {
  addVersion,
  countVersions,
  createSet,
  findVersionOrFail,
  publishSet,
  submitUnreviewed,
  unpublishItem,
  type VersionRow,
} from '@buffcore/modules/content';
import { resolveByRef } from '@buffcore/modules/inbox';
import type { Ctx } from '@buffcore/server';
import { requestRef } from '../access/request-ref.ts';
import { checkPublishable } from '../blocks/check.ts';
import { changingPages } from '../cache/purge.ts';
import { recordTags } from '../cache/tags.ts';
import { recordEvent } from '../seams/events.ts';
import { runPublishChecks } from '../seams/publish-check.ts';
import { ScheduleEntity } from './entities.ts';
import { noDraft, notLive } from './errors.ts';
import { recordKindOf } from './kinds.ts';
import { endRedirect, holdPaths, leaveRedirect } from './paths.ts';
import { seenDraft } from './revision.ts';
import { getRecord, heldPaths } from './status.ts';
import { lockRecord } from './write.ts';

/**
 * Publishing a record reuses content's sets (contract 4): a set of its one draft, approved by the
 * caller, so history and roll back stay content's. It opens no review item in the inbox, and
 * resolves a writer's open request to publish the record (`request_publish`). A person's or a
 * machine's call names the draft's revision it saw, refused once anyone saved since; the schedule's
 * job names the revision the editor scheduled. A publish that moves the record leaves a
 * permanent redirect at its old path; a redirect at its new path ends, since a page lives there
 * now. Its schedule, if any, is done. The product's checks before publish (`publishChecks`) run
 * last, under the same lock, and may refuse; `content_published` is emitted in the transaction.
 */
export async function publishRecord(
  ctx: Ctx,
  itemId: string,
  input: { versionId: string; revision: string },
  how: { scheduled?: boolean } = {},
): Promise<ContentRecordDetail> {
  return changingPages(ctx, async (em, changed) => {
    const inTx = { ...ctx, em };
    const item = await lockRecord(em, itemId);
    changed(recordTags(item));
    const kind = recordKindOf(ctx.app, item.kind);
    if (!item.draftVersionId) throw noDraft;
    const draft = (await seenDraft(em, item, input)) as VersionRow;
    checkPublishable(ctx.app, (draft.content as RecordContent).body, kind.blocks);
    const live = item.liveVersionId
      ? await findVersionOrFail(em, { id: item.liveVersionId })
      : null;
    const content = draft.content as RecordContent;
    const to = content.path;
    const from = live ? (live.content as RecordContent).path : null;
    await runPublishChecks(inTx, {
      itemId,
      kind: item.kind,
      locale: item.locale,
      content,
      live: live ? (live.content as RecordContent) : null,
    });
    const first = !(await countVersions(em, { itemId, publishedAt: { $ne: null } }));
    const set = await createSet(inTx, {
      kind: item.kind,
      title: (draft.content as RecordContent).title,
      locale: item.locale,
    });
    await addVersion(inTx, set.id, draft.id);
    // No review item: the caller approves it now, so nobody else reviews.
    await submitUnreviewed(inTx, set.id);
    await publishSet(inTx, set.id);
    await recordEvent(inTx, 'content_published', itemId, {
      version: draft.id,
      set: set.id,
      first,
      scheduled: how.scheduled === true,
      moved: from !== null && from !== to,
    });
    await resolveByRef(inTx, requestRef(itemId), 'published');
    await em.refresh(item);
    if (from && from !== to) await leaveRedirect(em, itemId, item.locale, from);
    await endRedirect(em, item.locale, to);
    await holdPaths(em, itemId, item.locale, await heldPaths(em, item));
    await em.nativeDelete(ScheduleEntity, { itemId });
    return getRecord(ctx.app, em, itemId);
  });
}

/**
 * Take a record down: it has no live version, its versions stay, and publishing again brings it
 * back. Its live path is free again unless its draft holds it. A scheduled draft still publishes
 * at its time: taking the live version down doesn't cancel the draft's schedule. Emits
 * `content_unpublished` in the transaction.
 */
export async function unpublishRecord(ctx: Ctx, itemId: string): Promise<ContentRecordDetail> {
  return changingPages(ctx, async (em, changed) => {
    const item = await lockRecord(em, itemId);
    changed(recordTags(item));
    recordKindOf(ctx.app, item.kind);
    if (!item.liveVersionId) throw notLive;
    await recordEvent({ ...ctx, em }, 'content_unpublished', itemId, {
      version: item.liveVersionId,
    });
    await unpublishItem({ ...ctx, em }, itemId);
    await em.refresh(item);
    await holdPaths(em, itemId, item.locale, await heldPaths(em, item));
    return getRecord(ctx.app, em, itemId);
  });
}
