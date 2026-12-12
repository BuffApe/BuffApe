import { createHash } from 'node:crypto';
import type { ImportOutcome, RecordContent } from '@buffcore/contracts/content';
import { type AppError, type Ctx, isAppError } from '@buffcore/server';
import { savedBody } from '../blocks/check.ts';
import { PathEntity, ScheduleEntity } from '../records/entities.ts';
import { pathTaken } from '../records/errors.ts';
import { recordKindOf } from '../records/kinds.ts';
import { revisionOf } from '../records/revision.ts';
import { getRecord } from '../records/status.ts';
import { createRecord, lockRecord, updateRecord } from '../records/write.ts';
import { draftChanged, duplicateItem } from './errors.ts';
import { canonical } from './markdown.ts';

/**
 * One imported record through the same save as an edit (`createRecord`, `updateRecord`), so every
 * check applies: the kind, the fields, the path and the blocks. Each record runs in its own
 * transaction, so a refused one leaves the others. A dry run saves too, then rolls back: what it
 * says is what the save would do. Never published: these write drafts only.
 */

/** A record to import, its kind and language settled. */
export interface Incoming {
  kind: string;
  locale: string;
  key?: string | undefined;
  content: RecordContent;
}

/** What an attempt reports: the outcome, without the record's ref and names. */
export type Attempt = Pick<
  ImportOutcome,
  'outcome' | 'itemId' | 'fingerprint' | 'reason' | 'cancelsSchedule'
>;

/** Thrown to roll a dry run's save back, carrying what it would have done. */
class DryRun extends Error {
  readonly result: Attempt;
  constructor(result: Attempt) {
    super('dry run');
    this.result = result;
  }
}

/** The fingerprint: the record the import would change, as it stands, and the record imported. */
export const fingerprintOf = (target: unknown, record: Incoming) =>
  createHash('sha256')
    .update(canonical([target, record.kind, record.locale, record.key ?? null, record.content]))
    .digest('hex');

/** A refusal as an outcome: its code, its sentence in the caller's language, its details. */
export function refusal(ctx: Ctx, error: AppError): Attempt {
  const message = ctx.t(error.messageKey, error.details as Record<string, string>);
  return {
    outcome: 'refused',
    cancelsSchedule: false,
    itemId: null,
    fingerprint: null,
    reason: { code: error.code, message, ...(error.details ? { details: error.details } : {}) },
  };
}

/**
 * What importing the record would do, with the record at its path locked: create one, update its
 * draft (taking its current revision under the lock), or nothing when its draft (or live version)
 * already holds the same content. `write` does it.
 */
async function plan(ctx: Ctx, record: Incoming, claimed: Set<string>) {
  const kind = recordKindOf(ctx.app, record.kind);
  const { path } = record.content;
  const held = await ctx.em.findOne(PathEntity, { locale: record.locale, path });
  if (!held) {
    const { key, ...rest } = record;
    return {
      outcome: 'create' as const,
      itemId: null,
      cancelsSchedule: false,
      fingerprint: fingerprintOf(null, record),
      write: async () => (await createRecord(ctx, { ...rest, ...(key ? { key } : {}) })).itemId,
    };
  }
  const item = await lockRecord(ctx.em, held.itemId);
  if (item.kind !== record.kind) throw pathTaken(path);
  if (claimed.has(item.id)) throw duplicateItem;
  claimed.add(item.id);
  const revision = await revisionOf(ctx.em, item);
  const draft = item.draftVersionId ?? null;
  const schedule = await ctx.em.findOne(ScheduleEntity, { itemId: item.id });
  const scheduled = schedule ? schedule.publishAt.toISOString() : null;
  const target = { itemId: item.id, draft, revision, live: item.liveVersionId ?? null, scheduled };
  const now = (await getRecord(ctx.app, ctx.em, item.id)).content;
  const body = savedBody(ctx.app, record.content.body, kind.blocks).body;
  const same = canonical(now) === canonical({ ...record.content, body });
  return {
    outcome: same ? ('unchanged' as const) : ('update' as const),
    // A save cancels the draft's schedule (`updateRecord`): say so before it happens.
    cancelsSchedule: !same && scheduled !== null,
    itemId: item.id,
    fingerprint: fingerprintOf(target, record),
    write: async () => {
      const input = { content: record.content, baseVersionId: draft, revision };
      return (await updateRecord(ctx, item.id, input)).itemId;
    },
  };
}

/**
 * Import one record. A dry run (`confirmWith` undefined) saves and rolls back, and gives the
 * fingerprint; a confirmed one saves only while the fingerprint is `confirmWith`, else it is
 * refused with `draft_changed`.
 */
export async function attempt(
  ctx: Ctx,
  record: Incoming,
  confirmWith: string | null | undefined,
  claimed: Set<string>,
): Promise<Attempt> {
  let fingerprint: string | null = null;
  try {
    return await ctx.em.transactional(async (em) => {
      const inTx = { ...ctx, em };
      const planned = await plan(inTx, record, claimed);
      if (confirmWith !== undefined && confirmWith !== planned.fingerprint) throw draftChanged;
      fingerprint = planned.fingerprint;
      const { outcome, cancelsSchedule } = planned;
      const done = { outcome, cancelsSchedule, fingerprint, reason: null };
      if (outcome === 'unchanged') return { ...done, itemId: planned.itemId };
      const itemId = await planned.write();
      if (confirmWith === undefined) throw new DryRun({ ...done, itemId: planned.itemId });
      return { ...done, itemId };
    });
  } catch (error) {
    if (error instanceof DryRun) return error.result;
    if (isAppError(error)) return { ...refusal(ctx, error), fingerprint };
    throw error;
  }
}
