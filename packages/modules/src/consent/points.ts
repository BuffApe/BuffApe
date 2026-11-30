import { type Ctx, hookPoint } from '@buffcore/server';
import { profileConsentRequired } from './errors.ts';

/** Consent's hook points (the kernel contract §4): asked by other packages, answered here. */

type Missing = (
  ctx: Ctx,
  profile: { profileId: string; accountId: string | null },
) => Promise<readonly string[] | null>;

/**
 * The required consent kinds a profile lacks, empty when none (consent answers); null when
 * consent isn't composed. `refuseUnconsented` refuses with it; the device picker leaves out a
 * profile it names.
 */
export const consentMissing = hookPoint<Missing>('consent.missing', 'first');

/**
 * Refuse a profile that lacks a required consent (`consentMissing`), with the kinds it lacks:
 * the one check devices, live sessions and uploads make, whoever is acting. Nothing is refused
 * while `consent` is off.
 */
export async function refuseUnconsented(
  ctx: Ctx,
  profile: { profileId: string; accountId: string | null },
): Promise<void> {
  const missing = await consentMissing.call(ctx.app, ctx, profile);
  if (missing?.length) throw profileConsentRequired(profile.profileId, missing);
}

/** A consent that was withdrawn, as the product hears of it. */
export interface WithdrawnConsent {
  id: string;
  kind: string;
  accountId: string;
  profileId: string | null;
}

type Withdrawn = (ctx: Ctx, consent: WithdrawnConsent) => Promise<void>;

/** A consent was withdrawn: the product decides what follows (e.g. deletion). */
export const onConsentWithdrawn = hookPoint<Withdrawn>('consent.onWithdrawn', 'all');
