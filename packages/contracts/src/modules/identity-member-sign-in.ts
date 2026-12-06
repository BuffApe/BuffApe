import { z } from 'zod';
import { ok } from '../common.ts';
import { route } from '../route.ts';
import { OperatorPasskey } from './identity-passkeys.ts';

/**
 * A member's own sign-in in the app ("Your sign-in"): their passkeys, while the product offers
 * them (`signIn.members.passkeys`), and removing one; their known devices (`signIn.newDevice`),
 * and removing one. Adding a passkey and signing in with one use
 * the sign-in library's own endpoints under `/v1/auth/passkey/*`, as operators' do.
 */

/**
 * A phone's sign-in device (`signIn.newDevice: 'confirm'`): the app keeps the ID the server made in
 * secure storage and sends it on each sign-in call (`new` before it has one); the server answers a
 * new ID in the same header. Browsers keep it in an httpOnly cookie instead and never see it.
 */
export const SIGN_IN_DEVICE_HEADER = 'x-ape-sign-in-device';

/**
 * The `details` of a password sign-in's 403 `confirm_device`: no session yet. The member is emailed
 * a code that works for `minutes`; `POST /v1/auth/sign-in/confirm-device { token, code }` then gives
 * the session. With `passkey` among the ways, signing in with a passkey confirms the device too.
 */
export const ConfirmDevice = z.object({
  token: z.string(),
  ways: z.array(z.enum(['email-code', 'passkey'])),
  minutes: z.number(),
});
export type ConfirmDevice = z.infer<typeof ConfirmDevice>;

/**
 * A device the member signed in on (`signIn.newDevice: 'confirm'`): its browser and system as far
 * as they can be told (null otherwise), and when it was first and last seen. Never its ID.
 */
export const MemberDevice = z.object({
  id: z.string(),
  browser: z.string().nullable(),
  system: z.string().nullable(),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
});
export type MemberDevice = z.infer<typeof MemberDevice>;

/** The signed-in member's own sign-in. */
export const MemberSignIn = z.object({
  /** `signIn.members.passkeys` in `buffcore.config.ts`. */
  passkeys: z.object({
    policy: z.enum(['off', 'offer']),
    /** Oldest first: names and dates only; the key never leaves the device. */
    list: z.array(OperatorPasskey),
  }),
  /**
   * `signIn.newDevice`. With `confirm`, a password sign-in from a device not listed here waits
   * for a code or a passkey; the list is empty with `off`.
   */
  devices: z.object({
    policy: z.enum(['off', 'confirm']),
    /** Last seen first. */
    list: z.array(MemberDevice),
  }),
});
export type MemberSignIn = z.infer<typeof MemberSignIn>;

export const getMemberSignIn = route({
  method: 'GET',
  path: '/v1/me/sign-in',
  person: true,
  response: MemberSignIn,
  name: 'get_member_sign_in',
  description:
    "The signed-in member's own passkeys and known devices, and whether the product offers or confirms them.",
  closedBecause: "Signing in is a person's",
});

export const removeMemberPasskey = route({
  method: 'DELETE',
  path: '/v1/me/passkeys/:passkeyId',
  person: true,
  params: z.object({ passkeyId: z.string().min(1) }),
  response: ok,
  name: 'remove_member_passkey',
  description: "Remove one of the signed-in member's passkeys; they sign in another way.",
  closedBecause: "Signing in is a person's",
});

export const removeMemberDevice = route({
  method: 'DELETE',
  path: '/v1/me/sign-in-devices/:deviceId',
  person: true,
  params: z.object({ deviceId: z.uuid() }),
  response: ok,
  name: 'remove_member_device',
  description:
    "Remove one of the signed-in member's known devices: it is signed out, and its next password sign-in is confirmed again.",
  closedBecause: "Signing in is a person's",
});
