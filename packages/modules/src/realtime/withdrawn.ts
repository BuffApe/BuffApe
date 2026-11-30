import { type Ctx, has } from '@buffcore/server';
import { consentMissing, onConsentWithdrawn, type WithdrawnConsent } from '../consent/index.ts';
import { accountProfileIds } from '../profiles/index.ts';
import { RtSession } from './entities.ts';
import { tellEnded } from './fanout.ts';
import { markEnded } from './sessions.ts';
import { report } from './socket.ts';

/** How a session ended when a withdrawal left its profile without a required consent. */
export const CONSENT_WITHDRAWN = 'consent_withdrawn';

/**
 * Withdrawal stops use at once (PRIVACY_SECURITY.md): each profile a withdrawn consent leaves
 * without a required one has its open live sessions ended, whoever started them, and their
 * sockets closed wherever they are (4410, so the client doesn't reconnect). A failure is reported
 * here, so the product's own `onConsentWithdrawn` still runs after this one.
 */
async function endUnconsented(ctx: Ctx, { accountId, profileId }: WithdrawnConsent) {
  if (!has(ctx.app, 'profiles')) return;
  // shortcut: a session whose start checked consent just before this sweep and was written just
  // after it goes on until it ends; check consent again when a ticket is renewed if that matters.
  try {
    const ids = profileId ? [profileId] : await accountProfileIds(ctx, accountId);
    const open = await ctx.em.find(RtSession, { profileId: { $in: ids }, endedAt: null });
    for (const id of new Set(open.map((s) => s.profileId as string))) {
      if (!(await consentMissing.call(ctx.app, ctx, { profileId: id, accountId }))?.length)
        continue;
      for (const session of open.filter((s) => s.profileId === id)) {
        await markEnded(ctx.app, session.id, CONSENT_WITHDRAWN);
        await tellEnded(ctx.app, session.id);
      }
    }
  } catch (error) {
    report(ctx.app, error, 'consent withdrawn', ctx.actor?.id);
  }
}

export const endOnWithdrawal = onConsentWithdrawn.add(endUnconsented);
