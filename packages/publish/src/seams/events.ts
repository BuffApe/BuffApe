// A record's events (contract 5, `CONTENT_EVENTS`), emitted by publish in the transaction of the
// write each is about, so an event commits with its write or not at all. A product acts on one
// with a subscriber: a job with `on: 'content_published'` (the `ape-add-event` skill), which reads
// the record's kind, path and locale from the item.
import { RECORD_SUBJECT } from '@buffcore/contracts/content';
import { emit } from '@buffcore/modules/events';
import type { Ctx } from '@buffcore/server';
import { ScheduleEntity } from '../records/entities.ts';

/** A record's events and their props. */
export interface RecordEvents {
  content_published: {
    version: string;
    set: string;
    first: boolean;
    scheduled: boolean;
    moved: boolean;
  };
  content_unpublished: { version: string };
  content_scheduled: {
    version: string;
    cleared: boolean;
    reason?: 'refused' | 'stale' | 'no_revision';
  };
  content_rolled_back: { set: string; restored?: string };
  content_deleted: { first_published: boolean };
}

/** Say that something happened to record `itemId`; `ctx.em` is the write's transaction. */
export async function recordEvent<N extends keyof RecordEvents>(
  ctx: Ctx,
  name: N,
  itemId: string,
  props: RecordEvents[N],
): Promise<void> {
  await emit(ctx, name, { subject: { type: RECORD_SUBJECT, id: itemId }, props: { ...props } });
}

/**
 * Clear record `itemId`'s schedule, if it has one, and say so (`content_scheduled`, `cleared`),
 * with why the schedule's job dropped it. `ctx.em` is the write's transaction. Whether there was
 * one.
 */
export async function clearSchedule(
  ctx: Ctx,
  itemId: string,
  reason?: RecordEvents['content_scheduled']['reason'],
): Promise<boolean> {
  const schedule = await ctx.em.findOne(ScheduleEntity, { itemId });
  if (!schedule) return false;
  await ctx.em.nativeDelete(ScheduleEntity, { itemId });
  await recordEvent(ctx, 'content_scheduled', itemId, {
    version: schedule.versionId,
    cleared: true,
    ...(reason ? { reason } : {}),
  });
  return true;
}
