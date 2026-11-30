import type { Actor, Ctx } from '@buffcore/server';
import type { CallerDevice } from '../notifications/index.ts';
import { findProfiles } from '../profiles/index.ts';
import { DEVICE, deviceOf } from './claims.ts';
import { Device } from './entities.ts';

/**
 * Notifications' device recipient: a device a message goes to. Its account, and the language of
 * the profile the message names when the device may act as it; null for a device that's gone.
 */
export async function deviceRecipient(
  ctx: Ctx,
  { deviceId, profileId }: { deviceId: string; profileId: string | null },
): Promise<{ accountId: string; profileLocale: string | null } | null> {
  const device = await ctx.em.findOne(Device, { id: deviceId });
  if (!device) return null;
  const [profile] =
    profileId && device.profileIds.includes(profileId)
      ? await findProfiles(ctx.em, [profileId], { accountId: device.accountId, live: true })
      : [];
  return { accountId: device.accountId, profileLocale: profile?.locale ?? null };
}

/** Notifications' caller device: the device an actor acts from, and the profile it acts as. */
export async function callerDeviceOf(actor: Actor): Promise<CallerDevice | null> {
  const device = deviceOf(actor);
  if (!device) return null;
  const profileId = actor.kind === DEVICE ? null : actor.id;
  return { deviceId: device.deviceId, accountId: device.accountId, profileId };
}
