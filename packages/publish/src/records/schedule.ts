import type { ContentRecordDetail } from '@buffcore/contracts/content';
import { type Ctx, enqueue, isAppError, type JobDef } from '@buffcore/server';
import { clearSchedule, recordEvent } from '../seams/events.ts';
import { ScheduleEntity } from './entities.ts';
import { noDraft } from './errors.ts';
import { recordKindOf } from './kinds.ts';
import { publishRecord } from './publish.ts';
import { seenDraft } from './revision.ts';
import { getRecord } from './status.ts';
import { lockRecord } from './write.ts';

/** The job that publishes a scheduled draft at its time. */
export const PUBLISH_SCHEDULED = 'publish.publish_scheduled';

interface Due {
  itemId: string;
  /** The time it was queued for: a job for a time since changed does nothing. */
  publishAt: string;
}

/**
 * Queue the publish for its time, keyed by item and time, so a new time is a new job. A job
 * queuing itself again adds when it ran, since its own row still holds its key while it runs.
 */
const queue = (ctx: Ctx, due: Due, again = '', wait = 0) =>
  enqueue(ctx, PUBLISH_SCHEDULED, due, {
    key: `${due.itemId}@${due.publishAt}${again}`,
    delay: Math.max(wait, Date.parse(due.publishAt) - Date.now()),
  });

/** How long a draft saved by a newer release waits before its publish is tried again. */
export const NEWER_RETRY_MS = 60 * 60 * 1000;

/**
 * Set when the record's draft publishes, or clear it (`publishAt: null`). The draft and revision
 * named must still be the record's: a save since refuses it, and a save after it cancels it. A
 * time already past publishes on the job's next run. Emits `content_scheduled` in the
 * transaction: `cleared` only when a schedule was cleared.
 */
export async function scheduleRecord(
  ctx: Ctx,
  itemId: string,
  input: { versionId: string; revision: string; publishAt: string | null },
): Promise<ContentRecordDetail> {
  return ctx.em.transactional(async (em) => {
    const item = await lockRecord(em, itemId);
    recordKindOf(ctx.app, item.kind);
    if (!item.draftVersionId) throw noDraft;
    await seenDraft(em, item, input);
    if (!input.publishAt) {
      await clearSchedule({ ...ctx, em }, itemId);
      return getRecord(ctx.app, em, itemId);
    }
    await em.nativeDelete(ScheduleEntity, { itemId });
    const publishAt = new Date(input.publishAt);
    em.create(ScheduleEntity, {
      itemId,
      versionId: input.versionId,
      revision: input.revision,
      publishAt,
    });
    await em.flush();
    await queue({ ...ctx, em }, { itemId, publishAt: publishAt.toISOString() });
    await recordEvent({ ...ctx, em }, 'content_scheduled', itemId, {
      version: input.versionId,
      cleared: false,
    });
    return getRecord(ctx.app, em, itemId);
  });
}

/**
 * Publish the scheduled draft, as the person who set the time. It reads the schedule again with
 * the record locked, so a schedule cleared or moved meanwhile does nothing; a job that runs before
 * its time (clocks differ) queues itself again for the rest. A refusal (the draft published,
 * replaced or saved since, so its revision changed; a path another record took; a field the kind
 * no longer allows) won't pass on a later try: the schedule is dropped (`content_scheduled`,
 * `cleared`, with `reason` `stale` or `refused`) and the refusal logged, so no record reads
 * "scheduled" past its time. A draft saved by a newer release (`newer_version`, after going back a release) keeps
 * its schedule: it is logged and tried again every hour, so it publishes once that release is back. Anything else throws, and the job tries again. A record taken down while its draft is
 * scheduled still goes live then: the schedule belongs to the draft.
 */
async function publishDue(payload: unknown, ctx: Ctx): Promise<void> {
  const due = payload as Due;
  try {
    await ctx.em.transactional(async (em) => {
      await lockRecord(em, due.itemId);
      const schedule = await em.findOne(ScheduleEntity, { itemId: due.itemId });
      if (!schedule || schedule.publishAt.toISOString() !== due.publishAt) return;
      if (schedule.publishAt.getTime() > Date.now()) {
        await queue({ ...ctx, em }, due, `#${Date.now()}`);
        return;
      }
      if (!schedule.revision) {
        ctx.log.warn({ itemId: due.itemId }, 'scheduled publish dropped: no revision scheduled');
        await clearSchedule({ ...ctx, em }, due.itemId, 'no_revision');
        return;
      }
      await publishRecord(
        { ...ctx, em },
        due.itemId,
        { versionId: schedule.versionId, revision: schedule.revision },
        { scheduled: true },
      );
    });
  } catch (error) {
    if (!isAppError(error)) throw error;
    ctx.log.warn({ itemId: due.itemId, code: error.code }, 'scheduled publish refused');
    if (error.code === 'newer_version') {
      await queue(ctx, due, `#${Date.now()}`, NEWER_RETRY_MS);
      return;
    }
    const reason = error.code === 'draft_stale' ? 'stale' : 'refused';
    await ctx.em.transactional((em) => clearSchedule({ ...ctx, em }, due.itemId, reason));
  }
}

export const jobs: JobDef[] = [{ name: PUBLISH_SCHEDULED, run: publishDue }];
