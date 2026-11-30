import {
  type Actor,
  type Ctx,
  hookPoint,
  type OutgoingPush,
  type PushOutcome,
} from '@buffcore/server';

/**
 * Notifications' hook points (the kernel contract §4): push and a device recipient are answered
 * by the packages that add them (`push`, `devices`), so notifications never imports either.
 */

type SendPush = (ctx: Ctx, push: OutgoingPush) => Promise<PushOutcome | null>;

/** Send one push to a recipient's tokens (`push` answers); with no answer, it isn't sent. */
export const sendPush = hookPoint<SendPush>('notifications.sendPush', 'first');

type DeviceRecipient = (
  ctx: Ctx,
  device: { deviceId: string; profileId: string | null },
) => Promise<{ accountId: string; profileLocale: string | null } | null>;

/**
 * A device recipient (`devices` answers): the device's account, and the language of the profile
 * the message names when the device may act as it. Null when it isn't a device any more.
 */
export const deviceRecipient = hookPoint<DeviceRecipient>('notifications.device', 'first');

/** The device a caller acts from, its account, and the profile it acts as, if any. */
export interface CallerDevice {
  deviceId: string;
  accountId: string;
  profileId: string | null;
}

/**
 * The device a caller acts from (`devices` answers, from the claims it gave its actor): what the
 * in-app list shows it, and where push reaches it. Null for anyone else.
 */
export const callerDevice = hookPoint<(actor: Actor) => Promise<CallerDevice | null>>(
  'notifications.callerDevice',
  'first',
);
