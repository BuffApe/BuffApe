import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { EntityManager } from '@buffcore/db';
import { type App, type Ctx, forbidden, notFound } from '@buffcore/server';
import { accountMembers, findAccount, signedInWithin, signInAgain } from '../identity/index.ts';
import { notify } from '../notifications/index.ts';
import { seedCtx } from '../shared/seeding.ts';
import { deviceOf as claimed } from './claims.ts';
import { devicesConfig } from './config.ts';
import { ProfileGate } from './entities.ts';
import { gateLocked, pinInvalid, pinWrong } from './errors.ts';
import { memberOf, removeDevice } from './grants.ts';

/**
 * The profile gate: one PIN per account, of the product's length, guarding the way from a device
 * in profile mode back to the member. Profile mode needs it first (`requirePin`). It is checked
 * on the server, where wrong tries count across all the account's devices and lock the gate for
 * the product's wait. Opening it signs nobody in: the app returns to a member session already on
 * the device, or offers to sign in or to leave (remove this device).
 */

/** The email that tells an account's members its PIN changed (a `notificationKinds` key). */
export const PIN_CHANGED = 'devices.pin_changed';

const scryptAsync = promisify(scrypt) as (
  pin: Buffer,
  salt: Buffer,
  length: number,
) => Promise<Buffer>;

/**
 * A PIN has few digits, so it is keyed with the server's secret before scrypt, as pairing codes
 * are: a copy of the database alone can't try them all.
 */
const derive = (app: App, pin: string, salt: Buffer) =>
  scryptAsync(createHmac('sha256', app.env.APE_AUTH_SECRET).update(pin).digest(), salt, 32);

/** The stored form: `salt:key`, both base64url. The PIN itself is never kept. */
export async function hashPin(app: App, pin: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('base64url')}:${(await derive(app, pin, salt)).toString('base64url')}`;
}

export async function pinMatches(app: App, pin: string, stored: string): Promise<boolean> {
  const [salt = '', key = ''] = stored.split(':');
  const expected = Buffer.from(key, 'base64url');
  const actual = await derive(app, pin, Buffer.from(salt, 'base64url'));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Whether one of the member's accounts has its PIN yet. */
export async function pinState(ctx: Ctx, accountId: string): Promise<{ set: boolean }> {
  memberOf(ctx, accountId);
  return { set: (await ctx.em.count(ProfileGate, { accountId })) > 0 };
}

/**
 * A member sets or changes the account's PIN, after a recent sign-in (the product's minutes,
 * else 10). A new PIN clears any lockout. Every member of the account is told by email, in their
 * own language, so a change nobody meant is noticed.
 */
export async function setPin(ctx: Ctx, accountId: string, pin: string): Promise<void> {
  memberOf(ctx, accountId);
  const { freshSignInMinutes = 10 } = devicesConfig(ctx.app);
  if (!signedInWithin(ctx, freshSignInMinutes)) throw signInAgain;
  const account = await storePin(ctx, accountId, pin);
  const members = await accountMembers(ctx.em, accountId);
  const data = { changedAt: new Date().toISOString(), timeZone: account.timeZone ?? 'UTC' };
  const to = members.map((m) => ({ kind: 'member' as const, id: m.userId }));
  await notify(ctx, PIN_CHANGED, to, data);
}

/**
 * For a product's seeds (development and staging): set an account's PIN as a member's change does
 * (`setPin`: the product's digits, a live account, stored hashed, any lockout cleared), without the
 * fresh sign-in or the email to the members. Each run sets it again.
 */
export async function seedPin(
  em: EntityManager,
  app: App,
  accountId: string,
  pin: string,
): Promise<void> {
  await storePin(seedCtx(em, app), accountId, pin);
}

/** Store the account's new PIN, hashed, and clear its lockout: the account it belongs to. */
async function storePin(ctx: Ctx, accountId: string, pin: string) {
  const { gate } = devicesConfig(ctx.app);
  if (!new RegExp(`^\\d{${gate.digits}}$`).test(pin)) throw pinInvalid(gate.digits);
  const account = await findAccount(ctx.em, accountId, { live: true });
  if (!account) throw notFound();
  await ctx.em.upsert(ProfileGate, { accountId, pinHash: await hashPin(ctx.app, pin) });
  await ctx.app.redis.del(triesKey(ctx.app, accountId));
  return account;
}

/**
 * The account's wrong tries in a row, so the count is shared by all its devices. Once it reaches
 * the product's `tries` the gate is shut until the key expires, `waitSeconds` after the last
 * counted try; tries while it is shut are refused and don't move that.
 */
const triesKey = (app: App, accountId: string) => `${app.keyPrefix}devices:gate:${accountId}`;

/**
 * Check the account's PIN. Each try is counted before the PIN is, in one Redis step, so tries
 * sent at once can't slip past the count. A right PIN starts the count again; the product's
 * `tries` wrong ones in a row shut the gate for `waitSeconds`.
 */
export async function checkPin(ctx: Ctx, accountId: string, pin: string): Promise<void> {
  const { app } = ctx;
  const { tries, waitSeconds } = devicesConfig(app).gate;
  const key = triesKey(app, accountId);
  const replies = await app.redis.multi().incr(key).expire(key, waitSeconds, 'NX').exec();
  const count = Number(replies?.[0]?.[1]);
  if (!(count <= tries)) {
    const left = await app.redis.pttl(key);
    throw gateLocked(Math.max(1, Math.ceil(left / 1000)));
  }
  const gate = await ctx.em.findOne(ProfileGate, { accountId });
  if (gate && (await pinMatches(app, pin, gate.pinHash))) {
    await app.redis.del(key);
    return;
  }
  await app.redis.expire(key, waitSeconds);
  if (count < tries) throw pinWrong(tries - count);
  throw gateLocked(waitSeconds);
}

/** The device behind this request (before or after a profile is picked); anyone else is refused. */
function deviceOf(ctx: Ctx): { deviceId: string; accountId: string } {
  const device = claimed(ctx.actor);
  if (!device) throw forbidden();
  return device;
}

/** A device opens the gate with its account's PIN. */
export async function openGate(ctx: Ctx, pin: string): Promise<void> {
  await checkPin(ctx, deviceOf(ctx).accountId, pin);
}

/** A device leaves profile mode through the gate: the PIN, then the device is removed. */
export async function leave(ctx: Ctx, pin: string): Promise<void> {
  const { deviceId, accountId } = deviceOf(ctx);
  await checkPin(ctx, accountId, pin);
  await removeDevice(ctx, deviceId);
}
