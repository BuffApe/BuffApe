import { createHash, randomBytes } from 'node:crypto';
import type {
  adminRemoveDevice,
  DeviceGrant,
  Device as DeviceView,
  ThisDevice,
} from '@buffcore/contracts/devices';
import type { InferEntity } from '@buffcore/db';
import { type App, AppError, type Ctx, type Describe, forbidden, notFound } from '@buffcore/server';
import { consentMissing, refuseUnconsented } from '../consent/index.ts';
import { findAccount } from '../identity/index.ts';
import { findProfiles } from '../profiles/index.ts';
import { deviceOf } from './claims.ts';
import { Device, ProfileGate } from './entities.ts';
import { deviceUnknown, pinRequired } from './errors.ts';

/**
 * Device grants: a random secret the device keeps, stored hashed on its `devices` row with the
 * profiles it may act as. The authenticate hook (`auth.ts`) reads grants through a Redis cache;
 * every change here clears the grant's cache entry, so the device's next request sees it.
 */

export const hashSecret = (secret: string) => createHash('sha256').update(secret).digest('hex');

/** The cached grant, by the hash of its secret (never the secret itself). */
export const grantKey = (app: App, secretHash: string) =>
  `${app.keyPrefix}devices:grant:${secretHash}`;

/** Drop grants from the cache, after their rows changed or went. */
export async function forgetGrants(app: App, secretHashes: readonly string[]): Promise<void> {
  if (secretHashes.length) await app.redis.del(...secretHashes.map((h) => grantKey(app, h)));
}

export const toDevice = (d: InferEntity<typeof Device>): DeviceView => ({
  id: d.id,
  accountId: d.accountId,
  name: d.name,
  profileIds: [...d.profileIds],
  createdBy: d.createdBy,
  createdAt: d.createdAt.toISOString(),
  lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
});

/** The signed-in member of this account, by ID; anyone else is refused. */
export function memberOf(ctx: Ctx, accountId: string): string {
  const actor = ctx.actor;
  if (!actor) throw new AppError('unauthenticated');
  if (!actor.accountIds?.includes(accountId)) throw forbidden();
  return actor.id;
}

/** Profile mode needs the account's PIN first (`gate.ts`): no device is set up without one. */
export async function requirePin(ctx: Ctx, accountId: string): Promise<void> {
  if (!(await ctx.em.count(ProfileGate, { accountId }))) throw pinRequired;
}

/**
 * The profiles a grant may name: the live account's own, not deleted, none missing a required
 * consent. Returns them without duplicates, in the order given.
 */
export async function checkProfiles(
  ctx: Ctx,
  accountId: string,
  profileIds: readonly string[],
): Promise<string[]> {
  const ids = [...new Set(profileIds)];
  if (!(await findAccount(ctx.em, accountId, { live: true }))) throw notFound();
  const found = await findProfiles(ctx.em, ids, { accountId, live: true });
  const missing = ids.filter((id) => !found.some((p) => p.id === id));
  if (missing.length) throw notFound({ profileIds: missing });
  for (const profileId of ids) await refuseUnconsented(ctx, { profileId, accountId });
  return ids;
}

/** A new grant: the device's row, and its secret, which only the device keeps. */
export async function createGrant(
  ctx: Ctx,
  input: { accountId: string; name: string; profileIds: string[]; createdBy: string },
): Promise<DeviceGrant> {
  const secret = randomBytes(32).toString('base64url');
  const device = ctx.em.create(Device, { ...input, secretHash: hashSecret(secret) });
  await ctx.em.flush();
  return { device: toDevice(device), secret };
}

/** A signed-in member turns the device they hold into profile mode: no code. */
export async function grantThisDevice(
  ctx: Ctx,
  accountId: string,
  input: { name: string; profileIds: string[] },
): Promise<DeviceGrant> {
  const createdBy = memberOf(ctx, accountId);
  await requirePin(ctx, accountId);
  const profileIds = await checkProfiles(ctx, accountId, input.profileIds);
  return createGrant(ctx, { accountId, name: input.name, profileIds, createdBy });
}

/** Device responses show only the account's member-facing profiles, including for old grants. */
async function filterDeviceProfiles(
  ctx: Ctx,
  accountId: string,
  devices: DeviceView[],
): Promise<void> {
  const profiles = await findProfiles(
    ctx.em,
    devices.flatMap((d) => d.profileIds),
    { accountId },
  );
  const visible = new Set(profiles.map((p) => p.id));
  for (const device of devices)
    device.profileIds = device.profileIds.filter((id) => visible.has(id));
}

/** An account's devices, oldest first. The caller checks who may see them. */
export async function listDevices(ctx: Ctx, accountId: string) {
  const rows = await ctx.em.find(Device, { accountId }, { orderBy: { createdAt: 'asc' } });
  const items = rows.map(toDevice);
  await filterDeviceProfiles(ctx, accountId, items);
  return { items };
}

/** A device in one of the signed-in member's accounts; anyone else's is not found. */
async function memberDevice(ctx: Ctx, deviceId: string) {
  const device = await ctx.em.findOne(Device, { id: deviceId });
  if (!device || !ctx.actor?.accountIds?.includes(device.accountId)) throw notFound();
  return device;
}

/** A member renames a device or changes which profiles it may act as. */
export async function updateDevice(
  ctx: Ctx,
  deviceId: string,
  changes: { name?: string | undefined; profileIds?: string[] | undefined },
): Promise<DeviceView> {
  const device = await memberDevice(ctx, deviceId);
  if (changes.name !== undefined) device.name = changes.name;
  if (changes.profileIds)
    device.profileIds = await checkProfiles(ctx, device.accountId, changes.profileIds);
  await ctx.em.flush();
  await forgetGrants(ctx.app, [device.secretHash]);
  const view = toDevice(device);
  await filterDeviceProfiles(ctx, device.accountId, [view]);
  return view;
}

/**
 * Remove a device: its row goes, and with its cache entry its grant, so its next request fails.
 * The caller decides who may: the Owner's route (People › Devices), or the device leaving itself.
 */
export async function removeDevice(ctx: Ctx, deviceId: string): Promise<void> {
  const device = await ctx.em.findOne(Device, { id: deviceId });
  if (!device) throw notFound();
  await ctx.em.nativeDelete(Device, { id: device.id });
  await forgetGrants(ctx.app, [device.secretHash]);
}

/**
 * What the Owner's removal changes, for its AI draft (People's safe action, v0.6): the device by
 * its account's display ID, never by its name (a `contact` mark).
 */
export const describeRemove: Describe<typeof adminRemoveDevice> = async ({ params }, ctx) => {
  const device = await ctx.em.findOne(Device, { id: params.deviceId });
  const account = device && (await findAccount(ctx.em, device.accountId));
  const effect = account
    ? ctx.t('devices.effects.removeDevice', { account: account.displayId })
    : ctx.t('devices.effects.removeGone');
  return {
    effects: [effect, ctx.t('devices.effects.removeLive')],
    undo: ctx.t('devices.undo.removeDevice'),
  };
};

/** A member removes a device of one of their accounts. */
export async function removeMemberDevice(ctx: Ctx, deviceId: string): Promise<void> {
  await removeDevice(ctx, (await memberDevice(ctx, deviceId)).id);
}

/** For a device in profile mode: itself, and the profiles that may use it now (the picker). */
export async function thisDevice(ctx: Ctx): Promise<ThisDevice> {
  const deviceId = deviceOf(ctx.actor)?.deviceId;
  if (!deviceId) throw forbidden();
  const device = await ctx.em.findOne(Device, { id: deviceId });
  if (!device) throw deviceUnknown;
  const { accountId } = device;
  const rows = await findProfiles(ctx.em, device.profileIds, { accountId, live: true });
  const profiles = [];
  for (const p of rows) {
    const missing = await consentMissing.call(ctx.app, ctx, { profileId: p.id, accountId });
    if (!missing?.length) profiles.push({ id: p.id, displayName: p.displayName, locale: p.locale });
  }
  return { device: { id: device.id, accountId, name: device.name }, profiles };
}
