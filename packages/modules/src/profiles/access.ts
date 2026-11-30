import {
  PROFILE_PAUSED,
  type ProfileAccess,
  type pauseProfile,
  type resumeProfile,
} from '@buffcore/contracts/profiles';
import { AppError, type Ctx, type Describe, has, notFound } from '@buffcore/server';
import { Profile } from './entities.ts';

/**
 * Pausing a profile (People's safe action, v0.6): the Owner pauses a profile and later resumes it.
 * While paused, no device can act as it (the devices feature refuses its requests with
 * `profilePaused`) and no new live session starts for it (`refusePaused`). Nothing is deleted.
 * Both are always-human actions: a machine's or an agent's call waits for a person.
 */

/** A request acting as a paused profile, or starting a live session for one. */
export const profilePaused = new AppError({
  code: PROFILE_PAUSED,
  status: 403,
  messageKey: 'profiles.errors.profilePaused',
});

async function liveProfile(ctx: Ctx, profileId: string) {
  const profile = await ctx.em.findOne(Profile, { id: profileId, deletedAt: null });
  if (!profile) throw notFound();
  return profile;
}

/** Pause a profile. Pausing a paused one keeps the time it was first paused. */
export async function pause(ctx: Ctx, profileId: string): Promise<ProfileAccess> {
  const profile = await liveProfile(ctx, profileId);
  const since = profile.pausedAt ?? new Date();
  profile.pausedAt = since;
  await ctx.em.flush();
  return { pausedAt: since.toISOString() };
}

/** Resume a profile: its devices act as it again at once (they read it on every request). */
export async function resume(ctx: Ctx, profileId: string): Promise<ProfileAccess> {
  const profile = await liveProfile(ctx, profileId);
  profile.pausedAt = null;
  await ctx.em.flush();
  return { pausedAt: null };
}

/**
 * Refuse a live session for a paused profile (`realtime` asks before it starts one). A product
 * without profiles has none to pause.
 */
export async function refusePaused(ctx: Ctx, profileId: string): Promise<void> {
  if (!has(ctx.app, 'profiles')) return;
  const paused = await ctx.em.count(Profile, { id: profileId, pausedAt: { $ne: null } });
  if (paused) throw profilePaused;
}

/** The profile as its AI draft names it: by display ID, never by name (a `contact` mark). */
async function named(ctx: Ctx, profileId: string): Promise<string> {
  const profile = await ctx.em.findOne(Profile, { id: profileId }, { fields: ['displayId'] });
  return profile?.displayId ?? profileId;
}

/** What pausing changes, for its AI draft. */
export const describePause: Describe<typeof pauseProfile> = async ({ params }, ctx) => {
  const profile = await named(ctx, params.profileId);
  return {
    effects: [ctx.t('profiles.effects.pause', { profile }), ctx.t('profiles.effects.kept')],
    undo: ctx.t('profiles.undo.pause', { profile }),
  };
};

/** What resuming changes, for its AI draft. */
export const describeResume: Describe<typeof resumeProfile> = async ({ params }, ctx) => {
  const profile = await named(ctx, params.profileId);
  return {
    effects: [ctx.t('profiles.effects.resume', { profile })],
    undo: ctx.t('profiles.undo.resume', { profile }),
  };
};
