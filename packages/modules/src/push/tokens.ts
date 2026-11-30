import type { PushTokenInput } from '@buffcore/contracts/push';
import { uuidv7 } from '@buffcore/db';
import {
  type Actor,
  type Ctx,
  forbidden,
  type NotificationRecipient,
  notFound,
} from '@buffcore/server';
import { callerDevice, storedKind } from '../notifications/index.ts';
import { PushToken } from './entities.ts';

/**
 * Push tokens: who registers one is who it reaches. A member and an operator by their user, a
 * device (`devices` says which a caller acts from, before or after a profile is picked) by the
 * device, with its account.
 */
interface Owner {
  to: NotificationRecipient;
  accountId: string | null;
}

async function ownerOf(ctx: Ctx, actor: Actor | null): Promise<Owner> {
  if (actor?.kind === 'member' || actor?.kind === 'operator')
    return { to: { kind: actor.kind, id: actor.id }, accountId: null };
  const device = actor && (await callerDevice.call(ctx.app, actor));
  if (device) return { to: { kind: 'device', id: device.deviceId }, accountId: device.accountId };
  throw forbidden({ reason: 'not_a_push_recipient' });
}

/** What is stored: the native token, or the subscription as JSON in one fixed shape. */
const storedValue = (input: PushTokenInput) =>
  input.kind === 'web'
    ? JSON.stringify({
        endpoint: input.subscription.endpoint,
        keys: { p256dh: input.subscription.keys.p256dh, auth: input.subscription.keys.auth },
      })
    : input.token;

/** Register the caller's token; a token someone else registered moves to the caller. */
export async function registerToken(ctx: Ctx, input: PushTokenInput): Promise<{ id: string }> {
  const { to, accountId } = await ownerOf(ctx, ctx.actor);
  const [row] = await ctx.em.execute<{ id: string }[]>(
    `insert into push_tokens (id, kind, value, recipient_kind, recipient_id, account_id, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, now(), now())
     on conflict (kind, value) do update set recipient_kind = excluded.recipient_kind,
       recipient_id = excluded.recipient_id, account_id = excluded.account_id, updated_at = now()
     returning id`,
    [uuidv7(), input.kind, storedValue(input), to.kind, to.id, accountId],
  );
  return { id: (row as { id: string }).id };
}

/** Remove one of the caller's tokens; anyone else's is not found. */
export async function removeToken(ctx: Ctx, tokenId: string): Promise<void> {
  const { to } = await ownerOf(ctx, ctx.actor);
  const deleted = await ctx.em.nativeDelete(PushToken, {
    id: tokenId,
    recipientKind: storedKind(to.kind),
    recipientId: to.id,
  });
  if (!deleted) throw notFound();
}

/** A recipient's tokens, oldest first. */
export const tokensOf = (ctx: Ctx, to: NotificationRecipient) =>
  ctx.em.find(
    PushToken,
    { recipientKind: storedKind(to.kind), recipientId: to.id },
    { orderBy: { createdAt: 'asc' } },
  );
