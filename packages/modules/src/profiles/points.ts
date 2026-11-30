import { type Ctx, hookPoint, type PrivacyDeletion } from '@buffcore/server';

/**
 * Profiles' hook points (the kernel contract §8): a package that owns a noun owns its hook points.
 * Products and packages with rows about a profile answer them.
 */

/** A profile as `onProfileCreated` tells of it. */
export interface CreatedProfile {
  id: string;
  accountId: string | null;
  isTest: boolean;
}

type Created = (ctx: Ctx, profile: CreatedProfile) => Promise<void>;

/**
 * A managed profile was created: set up the product's own rows, using `ctx.em`, inside the same
 * transaction, so a failing answer leaves no half-made profile.
 */
export const onProfileCreated = hookPoint<Created>('profiles.onCreated', 'all');

/** A profile being deleted alone, as `onDeleteProfile` hears of it. */
export interface ProfileDeletion {
  profileId: string;
  accountId: string | null;
  anonymousId: string;
}

type Delete = (ctx: Ctx, profile: ProfileDeletion) => Promise<PrivacyDeletion>;

/**
 * Delete a profile's rows, inside the deletion's transaction (`ctx.em`): marked fields and
 * content go; what stays is re-keyed to `anonymousId`. An account's deletion is privacy's
 * `onDeleteAccount`, whose `subjects.profile` lists the account's profiles.
 */
export const onDeleteProfile = hookPoint<Delete>('profiles.onDeleteProfile', 'all');
