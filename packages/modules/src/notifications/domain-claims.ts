import type { Ctx, ServiceFields } from '@buffcore/server';
import { serviceConfig } from '../ops/index.ts';
import { IdentityRefusal } from './providers/ses-identity.ts';
import { removeIdentity } from './providers/ses-identity-remove.ts';

/**
 * How long a member's domain claim may stay unverified: 72 hours, SES's own verification window.
 * One value, not a setting (docs/plans/ses-email.md, row 30).
 */
export const CLAIM_MS = 72 * 60 * 60 * 1000;
/**
 * How many expired claims one read cleans up, chosen at random: a request never waits on many
 * calls, and claims SES keeps refusing to remove cannot starve the others.
 */
const BATCH = 20;
const TABLE = 'notification_domain_claims';

/** Note when a member made a claim: only when that member's call made the identity at SES. */
export async function recordClaim(ctx: Ctx, account: string, domain: string): Promise<void> {
  await ctx.em.execute(
    `insert into ${TABLE} (domain, account_id, created_at) values (?, ?, ?)
     on conflict (domain) do update set account_id = excluded.account_id,
       created_at = excluded.created_at`,
    [domain, account, new Date(Date.now())],
  );
}

/** The claim is over (removed by a person, expired or verified): forget when it was made. */
export async function forgetClaim(ctx: Ctx, account: string, domain: string): Promise<void> {
  await ctx.em.execute(`delete from ${TABLE} where domain = ? and account_id = ?`, [
    domain,
    account,
  ]);
}

/**
 * Remove the claims that were not verified within `CLAIM_MS`, at SES and here, through the same
 * removal a member or the Owner uses (which refuses a verified identity: such a claim is kept, and
 * only its note is dropped). Lazy: done when a claim or a check reads the claims, for every
 * account's or for one account's. A claim SES could not remove keeps blocking (its identity is
 * still there) and is retried by the next read; its domain is returned so the owner is told
 * "not found", as for an expired claim. Nothing of SES's answer is kept or shown.
 */
export async function expireClaims(
  ctx: Ctx,
  fields: ServiceFields,
  onExpired: (account: string, domain: string) => Promise<void>,
  account?: string,
): Promise<Set<string>> {
  const cutoff = new Date(Date.now() - CLAIM_MS);
  const rows = await ctx.em.execute<{ domain: string; account_id: string }[]>(
    `select domain, account_id from ${TABLE} where created_at <= ?
     ${account ? 'and account_id = ?' : ''} order by random() limit ${BATCH}`,
    account ? [cutoff, account] : [cutoff],
  );
  const stuck = new Set<string>();
  for (const { domain, account_id } of rows) {
    try {
      await removeIdentity(ctx.app, fields, account_id, domain);
      await onExpired(account_id, domain);
    } catch (error) {
      const gone =
        error instanceof IdentityRefusal &&
        (error.reason === 'verified' || error.reason === 'notFound' || error.reason === 'own');
      if (!gone) {
        stuck.add(domain);
        continue;
      }
    }
    await ctx.em.execute(
      `delete from ${TABLE} where domain = ? and account_id = ? and created_at <= ?`,
      [domain, account_id, cutoff],
    );
  }
  return stuck;
}

/** The account's claims as its export shows them: the domain and when it was claimed. */
export const claimsOf = (ctx: Ctx, account: string) =>
  ctx.em.execute<{ domain: string; created_at: Date }[]>(
    `select domain, created_at from ${TABLE} where account_id = ? order by domain`,
    [account],
  );

/**
 * An account is deleted: its notes go, and its unverified identities are removed at SES on a best
 * effort (one that cannot be removed stays at SES until the Owner removes it).
 */
export async function dropAccountClaims(ctx: Ctx, account: string): Promise<void> {
  const fields = await serviceConfig(ctx, 'ses').catch(() => undefined);
  for (const { domain } of fields ? await claimsOf(ctx, account) : []) {
    await removeIdentity(ctx.app, fields as ServiceFields, account, domain).catch(() => undefined);
  }
  await ctx.em.execute(`delete from ${TABLE} where account_id = ?`, [account]);
}
