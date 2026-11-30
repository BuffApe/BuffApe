import type { Ctx } from '@buffcore/server';
import { findProfiles } from '../profiles/index.ts';
import { type ConsentKind, consentConfig } from './config.ts';
import { Consent } from './entities.ts';
import { consentRequired } from './errors.ts';

/**
 * Whether consent is in force. A test profile (no account, synthetic data only) needs none; a
 * check without an account passes only for a profile the `profiles` table says is a test profile.
 */

/** Who a check is about: an account (null for a test profile) and the profile, if any. */
export interface ConsentTarget {
  accountId: string | null;
  profileId?: string | null | undefined;
}

const kindOf = (ctx: Ctx, key: string): ConsentKind => {
  const { kinds } = consentConfig(ctx.app);
  const kind = Object.hasOwn(kinds, key) ? kinds[key] : undefined;
  if (!kind) throw new Error(`No consent kind "${key}" is configured`);
  return kind;
};

/** Without a target, the profile that is acting (a device in profile mode). */
function targetOf(ctx: Ctx, target: ConsentTarget | undefined): ConsentTarget {
  if (target) return target;
  const actor = ctx.actor;
  if (actor?.kind === 'profile' && actor.accountId) {
    return { accountId: actor.accountId, profileId: actor.id };
  }
  throw new Error('requireConsent needs { accountId, profileId } unless a profile is acting');
}

const isTestProfile = async (ctx: Ctx, profileId: string | null) =>
  Boolean(profileId) &&
  (await findProfiles(ctx.em, [profileId as string], { accountId: null })).some((p) => p.isTest);

/**
 * For product routes: throw `consent_required` (403) unless a record of this kind is in force for
 * the target, the profile itself when the kind is about one. With no target, the acting profile.
 */
export async function requireConsent(ctx: Ctx, key: string, target?: ConsentTarget): Promise<void> {
  const kind = kindOf(ctx, key);
  const { accountId, profileId = null } = targetOf(ctx, target);
  if (accountId === null) {
    if (await isTestProfile(ctx, profileId)) return;
    throw consentRequired(key);
  }
  if (kind.about === 'profile' && !profileId) {
    throw new Error(`Consent kind "${key}" is about a profile: name the profile`);
  }
  const about = kind.about === 'profile' ? profileId : null;
  const inForce = { accountId, kind: key, profileId: about, withdrawnAt: null };
  if (!(await ctx.em.count(Consent, inForce))) throw consentRequired(key);
}

/**
 * Consent's answer to `consentMissing`: the required kinds a profile lacks (empty when none).
 * Devices and live sessions keep a profile out until it is empty.
 */
export async function missingConsents(
  ctx: Ctx,
  profile: { profileId: string; accountId: string | null },
): Promise<readonly string[]> {
  const required = Object.entries(consentConfig(ctx.app).kinds).filter(([, k]) => k.required);
  const keys = required.map(([key]) => key);
  const { profileId, accountId } = profile;
  if (!required.length) return [];
  if (accountId === null) return (await isTestProfile(ctx, profileId)) ? [] : keys;
  const rows = await ctx.em.find(
    Consent,
    {
      accountId,
      withdrawnAt: null,
      kind: { $in: keys },
      $or: [{ profileId }, { profileId: null }],
    },
    { fields: ['kind', 'profileId'] },
  );
  const given = (key: string, kind: ConsentKind) => {
    const about = kind.about === 'profile' ? profileId : null;
    return rows.some((r) => r.kind === key && (r.profileId ?? null) === about);
  };
  return required.filter(([key, kind]) => !given(key, kind)).map(([key]) => key);
}
