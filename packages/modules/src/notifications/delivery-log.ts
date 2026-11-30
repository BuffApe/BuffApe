import type { DeliveryRow, DeliveryStatus } from '@buffcore/contracts/notifications';
import type { EntityManager, InferEntity } from '@buffcore/db';
import { type Ctx, hookPoint } from '@buffcore/server';
import { findPeople } from '../identity/index.ts';
import type { Notification } from './entities.ts';
import { kindsOf } from './kinds.ts';
import { newestFirst } from './paging.ts';
import { quietUntil, settingsOf } from './settings.ts';

/**
 * The delivery log (Owner, People › Messages): an account's rows on every channel, newest first,
 * with the recipient by name and the kind by its label. Email and push rows keep no copy.
 */

type Row = InferEntity<typeof Notification>;

/** Devices' names by ID, for the log: `devices` answers it while it is composed. */
export const deviceNamesOf = hookPoint<
  (em: EntityManager, ids: readonly string[]) => Promise<Map<string, string>>
>('notifications.deviceNames', 'first');

/**
 * Failed because no service of its channel is on: push's `no_push_service`, or every token's kind
 * off (`off:fcm`); email's refusal in production (`sendMail`).
 */
export function noService(reason: string | null | undefined): boolean {
  if (!reason) return false;
  if (reason === 'no_push_service' || reason.startsWith('No email service is on')) return true;
  return reason.split('; ').every((part) => part.startsWith('off:'));
}

const statusOf = (row: Row): DeliveryStatus =>
  row.status === 'failed' && noService(row.reason) ? 'no-service' : row.status;

/** Names by recipient ID: people from `users`, devices from `devices` when that feature is on. */
async function namesOf(ctx: Ctx, rows: readonly Row[]): Promise<Map<string, string>> {
  const ids = (kinds: string[]) => [
    ...new Set(rows.filter((r) => kinds.includes(r.recipientKind)).map((r) => r.recipientId)),
  ];
  const names = new Map<string, string>();
  for (const u of await findPeople(ctx.em, ids(['member', 'operator']))) names.set(u.id, u.name);
  const devices = ids(['device']);
  if (devices.length) {
    const found = await deviceNamesOf.call(ctx.app, ctx.em, devices);
    for (const [id, name] of found ?? []) names.set(id, name);
  }
  return names;
}

/** A held push goes when the person's quiet hours end, as `notify` reckoned when it held it. */
async function heldUntil(ctx: Ctx, row: Row): Promise<string | null> {
  if (row.status !== 'held' || row.recipientKind === 'device') return null;
  const { quietHours } = await settingsOf(ctx.em, row.recipientId);
  return quietUntil(row.createdAt, quietHours)?.toISOString() ?? null;
}

export async function listDeliveries(
  ctx: Ctx,
  accountId: string,
  query: { cursor?: string | undefined; limit: number },
) {
  const { rows: shown, nextCursor } = await newestFirst(ctx, { accountId }, query);
  const names = await namesOf(ctx, shown);
  const kinds = kindsOf(ctx.app);
  const items: DeliveryRow[] = [];
  for (const r of shown) {
    const label = kinds.get(r.kind)?.label;
    const status = statusOf(r);
    items.push({
      id: r.id,
      kind: r.kind,
      label: label ? ctx.t(label) : r.kind,
      channel: r.channel,
      recipientKind: r.recipientKind,
      to: names.get(r.recipientId) ?? null,
      locale: r.locale,
      at: r.createdAt.toISOString(),
      status,
      reason: status === 'no-service' ? null : (r.reason ?? null),
      heldUntil: await heldUntil(ctx, r),
      title: r.channel === 'in-app' ? (r.inAppTitle ?? null) : null,
    });
  }
  return { items, nextCursor };
}
