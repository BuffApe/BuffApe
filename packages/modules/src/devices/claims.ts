import { DEVICE_HEADER } from '@buffcore/contracts/devices';
import type { Actor } from '@buffcore/server';
import { actorKinds } from '../identity/index.ts';

/**
 * The actor kinds `devices` adds (the kernel contract §8) and what it keeps in their claims. A
 * device in profile mode is a `device` before a profile is picked, and that `profile` once one
 * is. Both are closed: they reach only routes that name them (`actors: ['device', 'profile']`),
 * never a member's or an operator's. A profile acts for the device's account (`accountId`); a
 * device acts for none. Both are a person at the device, so rules read them as people
 * (`rulesAs`); a profile's ID is the privacy subject `profile`, so a call it asked for goes with
 * it. Other packages read the device behind an actor through `deviceOf`, never the claims
 * themselves.
 */
export const DEVICE = 'device';
export const PROFILE = 'profile';

/** What an actor `devices` authenticated carries in `claims`. */
interface Claims {
  deviceId: string;
  accountId: string;
  /** A device's grant: the profiles it may act as. */
  profileIds?: readonly string[];
}

export const deviceKinds = actorKinds.add({
  [DEVICE]: {
    description: 'A device in profile mode before a profile is picked: it acts for no account.',
    header: DEVICE_HEADER,
    rulesAs: 'people',
  },
  [PROFILE]: {
    description: "A managed profile acting on a device in profile mode, for the device's account.",
    header: DEVICE_HEADER,
    rulesAs: 'people',
    subject: 'profile',
  },
});

/** The device's own actor, before a profile is picked. */
export const deviceActor = (grant: Required<Claims>): Actor => ({
  kind: DEVICE,
  id: grant.deviceId,
  claims: { deviceId: grant.deviceId, accountId: grant.accountId, profileIds: grant.profileIds },
});

/** The profile a device acts as, for the device's account, in the profile's language. */
export const profileActor = (grant: Claims, profileId: string, locale?: string): Actor => ({
  kind: PROFILE,
  id: profileId,
  accountId: grant.accountId,
  ...(locale ? { locale } : {}),
  claims: { deviceId: grant.deviceId, accountId: grant.accountId },
});

/**
 * The device behind an actor `devices` authenticated, before or after a profile is picked, with
 * its account and the profiles its grant names (empty once one is picked); null for anyone else.
 */
export function deviceOf(
  actor: Actor | null,
): { deviceId: string; accountId: string; profileIds: readonly string[] } | null {
  if (actor?.kind !== DEVICE && actor?.kind !== PROFILE) return null;
  const claims = actor.claims as Partial<Claims> | undefined;
  if (!claims?.deviceId || !claims.accountId) return null;
  return {
    deviceId: claims.deviceId,
    accountId: claims.accountId,
    profileIds: claims.profileIds ?? [],
  };
}
