import type { InAppNotification } from '@buffcore/contracts/notifications';
import type { InferEntity } from '@buffcore/db';
import { type Ctx, notFound } from '@buffcore/server';
import { Notification } from './entities.ts';
import { newestFirst } from './paging.ts';
import { callerDevice } from './points.ts';
import { type StoredRecipientKind, storedKind } from './recipients.ts';

/**
 * The in-app list (the `in-app-notifications` feature): the caller's own `in-app` rows. A member
 * or an operator reads the rows sent to them; a device (`devices` says which a caller acts from)
 * the rows sent to it that name no profile; a profile on a device those and the ones that name
 * it. Nobody reads another's rows.
 */

/** Whose rows: always in-app; a profile's also match rows that name no profile (`$or`). */
interface Where {
  channel: 'in-app';
  recipientKind: StoredRecipientKind;
  recipientId: string;
  profileId?: null;
  $or?: { profileId: string | null }[];
}

/** The caller's in-app rows, or null when the caller receives none (e.g. a preview). */
async function mine(ctx: Ctx): Promise<Where | null> {
  if (!ctx.app.product.features.includes('in-app-notifications')) throw notFound();
  const actor = ctx.actor;
  if (actor?.kind === 'member' || actor?.kind === 'operator') {
    return { channel: 'in-app', recipientKind: storedKind(actor.kind), recipientId: actor.id };
  }
  const on = actor && (await callerDevice.call(ctx.app, actor));
  if (!on) return null;
  const device = { channel: 'in-app', recipientKind: 'device', recipientId: on.deviceId } as const;
  if (!on.profileId) return { ...device, profileId: null };
  return { ...device, $or: [{ profileId: on.profileId }, { profileId: null }] };
}

const toItem = (r: InferEntity<typeof Notification>): InAppNotification => ({
  id: r.id,
  kind: r.kind,
  title: r.inAppTitle ?? '',
  body: r.inAppBody ?? '',
  link: r.link ?? null,
  at: r.createdAt.toISOString(),
  readAt: r.readAt?.toISOString() ?? null,
});

/** Newest first, a page at a time (`newestFirst`). */
export async function listInApp(ctx: Ctx, query: { cursor?: string | undefined; limit: number }) {
  const where = await mine(ctx);
  if (!where) return { items: [], nextCursor: null };
  const { rows, nextCursor } = await newestFirst(ctx, where, query);
  return { items: rows.map(toItem), nextCursor };
}

export async function unreadCount(ctx: Ctx): Promise<{ count: number }> {
  const where = await mine(ctx);
  return { count: where ? await ctx.em.count(Notification, { ...where, readAt: null }) : 0 };
}

/** Mark one read; another person's row, or none, is not found. A read row keeps its first time. */
export async function markRead(ctx: Ctx, id: string): Promise<void> {
  const where = await mine(ctx);
  const row = where ? await ctx.em.findOne(Notification, { ...where, id }) : null;
  if (!row) throw notFound();
  row.readAt ??= new Date();
  await ctx.em.flush();
}

export async function markAllRead(ctx: Ctx): Promise<void> {
  const where = await mine(ctx);
  if (!where) return;
  await ctx.em.nativeUpdate(Notification, { ...where, readAt: null }, { readAt: new Date() });
}
