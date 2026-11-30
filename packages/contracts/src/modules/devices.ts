import { z } from 'zod';
import { ok, zId } from '../common.ts';
import { route } from '../route.ts';

/**
 * Devices in profile mode (the `devices` feature, IDENTITY_ACCESS.md): a member turns this device
 * into profile mode or makes a pairing code another device enters; either way the device gets a
 * grant, a secret it sends on every request, to act as the account's profiles it names.
 */

/** Carries a device's grant, the secret a device in profile mode holds. Never logged. */
export const DEVICE_HEADER = 'x-ape-device';

/** The profile a device in profile mode acts as, one of those its grant names. */
export const PROFILE_HEADER = 'x-ape-profile';

const name = z.string().trim().min(1).max(60);
/** The profiles a device may act as: the account's own, each with its required consents. */
const profileIds = z.array(zId).min(1).max(50);

/** A device in profile mode, as its account's members and the Owner see it. */
export const Device = z.object({
  id: zId,
  accountId: zId,
  name: z.string(),
  profileIds: z.array(zId),
  /** The member who set it up. */
  createdBy: zId,
  createdAt: z.iso.datetime(),
  /** Updated at most every few minutes while the device is used. */
  lastSeenAt: z.iso.datetime().nullable(),
});
export type Device = z.infer<typeof Device>;

/** A new grant: the device, and the secret it sends in `x-ape-device`. Shown once. */
export const DeviceGrant = z.object({ device: Device, secret: z.string() });
export type DeviceGrant = z.infer<typeof DeviceGrant>;

/** What a device in profile mode reads about itself: the profiles that may use it now. */
export const ThisDevice = z.object({
  device: z.object({ id: zId, accountId: zId, name: z.string() }),
  profiles: z.array(z.object({ id: zId, displayName: z.string(), locale: z.string() })),
});
export type ThisDevice = z.infer<typeof ThisDevice>;

export const listDevices = route({
  method: 'GET',
  path: '/v1/accounts/:accountId/devices',
  params: z.object({ accountId: zId }),
  response: z.object({ items: z.array(Device) }),
  name: 'list_account_devices',
  description:
    "The devices in profile mode of one of the signed-in member's accounts, oldest first.",
  closedBecause: "A person's device setup or gated session",
});

export const createDevice = route({
  method: 'POST',
  path: '/v1/accounts/:accountId/devices',
  params: z.object({ accountId: zId }),
  body: z.object({ name, profileIds }),
  response: DeviceGrant,
  name: 'create_device',
  noReplay: true,
  description:
    "Turn the member's own device into profile mode, for the account's profiles given: the answer holds the grant's secret, shown once.",
  closedBecause: "A person's device setup or gated session",
});

export const createPairingCode = route({
  method: 'POST',
  path: '/v1/accounts/:accountId/devices/pairing-code',
  params: z.object({ accountId: zId }),
  body: z.object({ profileIds }),
  response: z.object({ code: z.string(), expiresAt: z.iso.datetime() }),
  name: 'create_pairing_code',
  noReplay: true,
  description:
    'A pairing code another device enters to act as the profiles given: digits of the product’s length, working once for the product’s minutes. A new code replaces the account’s last one.',
  closedBecause: "A person's device setup or gated session",
});

export const pairDevice = route({
  method: 'POST',
  path: '/v1/devices/pair',
  access: 'public',
  body: z.object({ code: z.string().trim().min(1).max(20), name }),
  response: DeviceGrant,
  name: 'pair_device',
  noReplay: true,
  description:
    'Pair this device with a code a member made: the answer holds the grant’s secret, shown once. Limited per IP address.',
  closedBecause: "A person's device setup or gated session",
});

export const updateDevice = route({
  method: 'PATCH',
  path: '/v1/devices/:deviceId',
  params: z.object({ deviceId: zId }),
  body: z.object({ name: name.optional(), profileIds: profileIds.optional() }),
  response: Device,
  name: 'update_device',
  description:
    "Rename a device in one of the signed-in member's accounts, or change the profiles it may act as.",
  closedBecause: "A person's device setup or gated session",
});

export const removeDevice = route({
  method: 'DELETE',
  path: '/v1/devices/:deviceId',
  params: z.object({ deviceId: zId }),
  response: ok,
  name: 'remove_account_device',
  description:
    "Remove a device from one of the signed-in member's accounts: its next request is refused.",
  closedBecause: "A person's device setup or gated session",
});

export const getDevice = route({
  method: 'GET',
  path: '/v1/device',
  response: ThisDevice,
  actors: ['device', 'profile'],
  name: 'get_device',
  description:
    'For a device in profile mode: itself, and the profiles that may use it now (for the picker).',
  closedBecause: "A person's device setup or gated session",
});

export const adminListDevices = route({
  method: 'GET',
  path: '/v1/admin/accounts/:accountId/devices',
  params: z.object({ accountId: zId }),
  response: z.object({ items: z.array(Device) }),
  roles: ['owner'],
  name: 'list_devices',
  description: "An account's devices in profile mode, oldest first.",
  closedBecause: "An operator's console action",
});

export const adminRemoveDevice = route({
  method: 'DELETE',
  path: '/v1/admin/devices/:deviceId',
  params: z.object({ deviceId: zId }),
  response: ok,
  roles: ['owner'],
  name: 'remove_device',
  action: { risk: 'low', alwaysHuman: true },
  mcp: true,
  description:
    "Remove an account's device in profile mode: its next request is refused, and it must be set up again to act as the account's profiles.",
});

/**
 * The profile gate's PIN as typed: digits only. The product's length is checked on the server.
 * The gate's answers depend on it, so they are never replayed for an idempotency key.
 */
const pin = z.string().regex(/^\d{1,12}$/);

export const getPin = route({
  method: 'GET',
  path: '/v1/accounts/:accountId/pin',
  params: z.object({ accountId: zId }),
  response: z.object({ set: z.boolean() }),
  name: 'get_pin',
  description:
    "Whether one of the signed-in member's accounts has its profile gate PIN yet: profile mode needs one first.",
  closedBecause: "A person's device setup or gated session",
});

export const setPin = route({
  method: 'PUT',
  path: '/v1/accounts/:accountId/pin',
  params: z.object({ accountId: zId }),
  body: z.object({ pin }),
  response: ok,
  name: 'set_pin',
  description:
    "Set or change the account's profile gate PIN, of the product's length. Needs a sign-in within the product's minutes (sign_in_again otherwise); every member of the account is emailed that it changed.",
  closedBecause: "A person's device setup or gated session",
});

export const openGate = route({
  method: 'POST',
  path: '/v1/device/gate',
  body: z.object({ pin }),
  response: ok,
  actors: ['device', 'profile'],
  name: 'open_gate',
  noReplay: true,
  description:
    "For a device in profile mode: check the account's PIN. Wrong ones count across all the account's devices, and the product's tries lock the gate for its wait. It never signs anyone in.",
  closedBecause: "A person's device setup or gated session",
});

export const leaveDevice = route({
  method: 'POST',
  path: '/v1/device/leave',
  body: z.object({ pin }),
  response: ok,
  actors: ['device', 'profile'],
  name: 'leave_device',
  noReplay: true,
  description:
    "For a device in profile mode: check the account's PIN as the gate does, then remove this device. Its next request is refused.",
  closedBecause: "A person's device setup or gated session",
});
