import type { PrivacyRequest as RequestView } from '@buffcore/contracts/privacy';
import type { EntityManager } from '@buffcore/db';
import { type Ctx, enqueue, notFound, pageOf, type Subject } from '@buffcore/server';
import { findAccount, setAccountDeleted } from '../identity/index.ts';
import { profileIdOf } from './adapter.ts';
import { privacySettings } from './config.ts';
import { PrivacyRequest, type PrivacyRequestRow } from './entities.ts';
import { notCancellable } from './errors.ts';
import { aloneOf } from './people.ts';

/**
 * Privacy's actions: ask for an export or a deletion, cancel a deletion during its hold, list an
 * account's requests. The member's and the Owner's routes both call these (one action, two
 * doors); a product's own code may too, as the system.
 */

/** Makes an export's ZIP. */
export const EXPORT_JOB = 'privacy.export';
/** Runs a deletion once its hold is over. */
export const DELETE_JOB = 'privacy.delete';
/** Tells the account's members a deletion was asked, and until when they can cancel it. */
export const ASKED_JOB = 'privacy.deletion-asked';

const DAY_MS = 86_400_000;

/** A request as the API shows it. */
export const toRequest = (r: PrivacyRequestRow): RequestView => ({
  id: r.id,
  type: r.type,
  accountId: r.accountId,
  profileId: profileIdOf(r),
  status: r.status,
  askedBy: r.askedBy,
  askedByKind: r.askedByKind,
  askedAt: r.askedAt.toISOString(),
  holdUntil: r.holdUntil?.toISOString() ?? null,
  expiresAt: r.expiresAt?.toISOString() ?? null,
  endedAt: r.endedAt?.toISOString() ?? null,
});

const askedBy = (ctx: Ctx) => ({
  askedBy: ctx.actor?.id ?? 'system',
  askedByKind: ctx.actor?.kind ?? ('system' as const),
});

async function requireAccount(ctx: Ctx, accountId: string): Promise<void> {
  if (!(await findAccount(ctx.em, accountId))) throw notFound();
}

/**
 * A subject of this account a member may delete alone (its owner adds it to `privacySubjects`
 * with `alone`): never one of another account, nor one with none (a test profile).
 */
async function requireSubject(ctx: Ctx, accountId: string, subject: Subject): Promise<void> {
  const found = await aloneOf(ctx.app, subject.type)?.find(ctx, subject.id);
  if (found?.accountId !== accountId) throw notFound();
}

/** Where a request's subject is: none for the whole account. */
type Target = Pick<PrivacyRequestRow, 'accountId' | 'subjectType' | 'subjectId'>;

/**
 * Mark an account or a subject deleted, so it stops being used while the deletion waits, or
 * (`null`) in use again when it is cancelled.
 */
async function markDeleted(ctx: Ctx, em: EntityManager, target: Target, at: Date | null) {
  const { subjectType, subjectId } = target;
  if (!subjectType || !subjectId) return setAccountDeleted(em, target.accountId, at);
  const alone = aloneOf(ctx.app, subjectType);
  if (!alone) throw new Error(`No package deletes a "${subjectType}" alone any more`);
  await alone.setDeleted(em, subjectId, at);
}

/** Ask for an account's export, made on the worker. Asking while one is being made answers it. */
export async function askExport(ctx: Ctx, accountId: string): Promise<RequestView> {
  await requireAccount(ctx, accountId);
  const making = await ctx.em.findOne(PrivacyRequest, {
    accountId,
    type: 'export',
    status: 'waiting',
  });
  if (making) return toRequest(making);
  const row = ctx.em.create(PrivacyRequest, {
    type: 'export',
    accountId,
    status: 'waiting',
    ...askedBy(ctx),
  });
  await ctx.em.flush();
  await enqueue(ctx, EXPORT_JOB, { requestId: row.id }, { key: row.id });
  return toRequest(row);
}

/**
 * Ask to delete an account, or one subject of it (a profile). It stops being used at once
 * (`deleted_at`); the deletion runs after the product's hold, unless cancelled before. Asking
 * again while one waits (or failed and is tried again) answers that one.
 */
export async function askDeletion(
  ctx: Ctx,
  accountId: string,
  subject?: Subject,
): Promise<RequestView> {
  await requireAccount(ctx, accountId);
  if (subject) await requireSubject(ctx, accountId, subject);
  const target = { accountId, subjectType: subject?.type ?? null, subjectId: subject?.id ?? null };
  const holdMs = privacySettings(ctx.app).holdDays * DAY_MS;
  const { row, asked } = await ctx.em.transactional(async (tx) => {
    const pending = await tx.findOne(PrivacyRequest, {
      ...target,
      type: 'deletion',
      status: { $in: ['waiting', 'failed'] },
    });
    if (pending) return { row: pending, asked: false };
    const now = new Date();
    const holdUntil = new Date(now.getTime() + holdMs);
    const created = tx.create(PrivacyRequest, {
      type: 'deletion',
      ...target,
      status: 'waiting',
      ...askedBy(ctx),
      askedAt: now,
      holdUntil,
    });
    await markDeleted(ctx, tx, target, now);
    return { row: created, asked: true };
  });
  if (asked) {
    await enqueue(ctx, DELETE_JOB, { requestId: row.id }, { key: row.id, delay: holdMs });
    await enqueue(ctx, ASKED_JOB, { requestId: row.id }, { key: row.id });
  }
  return toRequest(row);
}

/** A request by its ID; not found when there is none. */
export async function getRequest(ctx: Ctx, requestId: string): Promise<PrivacyRequestRow> {
  const row = await ctx.em.findOne(PrivacyRequest, { id: requestId });
  if (!row) throw notFound();
  return row;
}

/**
 * Cancel a deletion during its hold: the account or subject is in use again. One conditional
 * update, so a deletion that has started (its job holds the row) can't also be cancelled.
 */
export async function cancelDeletion(ctx: Ctx, requestId: string): Promise<RequestView> {
  const now = new Date();
  return ctx.em.transactional(async (tx) => {
    const cancelled = await tx.nativeUpdate(
      PrivacyRequest,
      { id: requestId, type: 'deletion', status: 'waiting', holdUntil: { $gt: now } },
      { status: 'cancelled', endedAt: now },
    );
    if (!cancelled) throw notCancellable;
    const row = await tx.findOneOrFail(PrivacyRequest, { id: requestId }, { refresh: true });
    await markDeleted(ctx, tx, row, null);
    return toRequest(row);
  });
}

/** An account's requests, newest first. */
export async function listRequests(
  ctx: Ctx,
  accountId: string,
  query: { cursor?: string | undefined; limit: number },
) {
  const rows = await ctx.em.find(
    PrivacyRequest,
    { accountId, ...(query.cursor ? { id: { $lt: query.cursor } } : {}) },
    { orderBy: { id: 'desc' }, limit: query.limit + 1 },
  );
  return pageOf(rows.map(toRequest), query.limit);
}
