import { ACCOUNT_ID, AppError, type Ctx, forbidden, throughDoor } from '@buffcore/server';
import { serviceConfig } from '../ops/index.ts';
import { expireClaims, forgetClaim, recordClaim } from './domain-claims.ts';
import {
  checkIdentity,
  createIdentity,
  type DomainIdentity,
  type DomainStatus,
  type IdentityReason,
  IdentityRefusal,
} from './providers/ses-identity.ts';
import { removeIdentity } from './providers/ses-identity-remove.ts';

/**
 * Domain identities at Amazon SES, for products that send for many accounts: functions, not routes
 * (a product shows the records itself, and no machine door reaches them). Each is an Owner's
 * action in the console's context, as the intake-key helpers are: it uses the AWS key the Owner
 * keeps in Admin › Services, and a write is audited. The decisions behind them:
 * docs/plans/ses-email.md, slice 3.
 */
export type { DnsRecord, DomainIdentity, DomainStatus } from './providers/ses-identity.ts';

const KEY = 'notifications.ses.identity';
type Reason = IdentityReason | 'off' | 'account' | 'quota';
const BAD = { code: 'bad_request', status: 400 };
const CLASH = { code: 'conflict', status: 409 };
const GONE = { code: 'unavailable', status: 502 };
const REASONS: Record<Reason, { code: string; status: number }> = {
  off: BAD,
  account: BAD,
  domain: BAD,
  own: BAD,
  mailFrom: BAD,
  taken: CLASH,
  overlap: CLASH,
  verified: CLASH,
  tooMany: CLASH,
  limit: CLASH,
  quota: CLASH,
  notFound: { code: 'not_found', status: 404 },
  unexpected: GONE,
  failed: GONE,
};

const refused = (reason: Reason, details?: Record<string, unknown>) =>
  new AppError({ ...REASONS[reason], messageKey: `${KEY}.${reason}` }, details);

/** Only a console Owner, in a session of their own (not a key, a preview or an unfinished sign-in). */
function requireOwner(ctx: Ctx): void {
  const actor = ctx.actor;
  if (
    actor?.kind !== 'operator' ||
    !actor.roles?.includes('owner') ||
    throughDoor(actor) ||
    actor.preview ||
    actor.needsTwoFactor
  ) {
    throw forbidden();
  }
}

/** The `ses` service's fields, or a plain refusal when it is not the email service that is on. */
async function fieldsOf(ctx: Ctx, account: string) {
  if (!ACCOUNT_ID.test(String(account))) throw refused('account');
  const fields = await serviceConfig(ctx, 'ses');
  if (!fields) throw refused('off');
  return fields;
}

/** Turn what the provider refused into an error with a translated key. */
async function run<T>(attempt: () => Promise<T>): Promise<T> {
  try {
    return await attempt();
  } catch (error) {
    if (error instanceof IdentityRefusal) {
      if (error.failure === 'quota') throw refused('quota');
      throw refused(error.reason, error.failure ? { failure: error.failure } : undefined);
    }
    throw error;
  }
}

/** One audit row for a write at SES: who, which account and domain, never a key or a record. */
const audit = (ctx: Ctx, action: string, account: string, domain: string, memberId?: string) =>
  ctx.app.hooks.call('server.audit', ctx, {
    action: `notifications.${action}_domain_identity`,
    objectType: 'domain_identity',
    objectId: domain,
    result: 'ok',
    detail: { accountId: account, domain, ...(memberId === undefined ? {} : { memberId }) },
  });

/**
 * One audit row for a claim that expired, written by the system and not by the member whose read
 * noticed it: the row names another account's domain, which must not reach this member's export.
 */
const expiry = (ctx: Ctx) => async (account: string, domain: string) => {
  const system: Ctx = { ...ctx, actor: { kind: 'system', id: 'system' } };
  delete system.pathAccountId;
  delete system.screen;
  await audit(system, 'expire', account, domain);
};

/**
 * Set up `domain` at Amazon SES for `account` (an account ID): the identity with Easy DKIM, and a
 * custom MAIL FROM subdomain when `mailFrom` (one label) is given. Returns the DNS records to show:
 * the DKIM CNAMEs, and the MAIL FROM MX and SPF TXT when asked for. They hold nothing secret. The
 * domain's own receiving MX is not among them (inbound mail comes later). Asking again for the
 * same account and domain returns the records again; a domain that is, is under or is above one
 * set up for another account is refused. Sending from it works once `checkDomainIdentity` says
 * `verified` (and within a minute of that). An Owner's action: audited.
 *
 * A member's claim (`createMemberDomainIdentity`) not verified within 72 hours is removed when the
 * next claim, or a check of its account, reads the claims: it then stops blocking others and
 * counting against the caps (`domain-claims.ts`). A verified identity is never removed.
 */
export async function createDomainIdentity(
  ctx: Ctx,
  account: string,
  domain: string,
  options: { mailFrom?: string } = {},
): Promise<DomainIdentity> {
  requireOwner(ctx);
  return createIdentityForAccount(ctx, account, domain, options);
}

/** Internal operations shared by the Owner and member entry points after authorization. */
export async function createIdentityForAccount(
  ctx: Ctx,
  account: string,
  domain: string,
  options: { mailFrom?: string },
  memberId?: string,
): Promise<DomainIdentity> {
  const fields = await fieldsOf(ctx, account);
  // expired claims go first, so they neither block this one nor count against the caps
  await expireClaims(ctx, fields, expiry(ctx));
  const track = { created: false };
  let made: DomainIdentity;
  try {
    made = await run(() =>
      createIdentity(ctx.app, fields, account, domain, options.mailFrom, track),
    );
  } finally {
    // a claim starts when a member makes the identity, even if a later step failed
    if (track.created && memberId !== undefined) await recordClaim(ctx, account, domain);
  }
  // an Owner's setup is never a claim: it does not expire
  if (memberId === undefined) await forgetClaim(ctx, account, domain);
  await audit(ctx, 'create', account, domain, memberId);
  return made;
}

/** Whether the account's `domain` is `pending`, `verified` or `failed`, and which parts are missing. */
export async function checkDomainIdentity(
  ctx: Ctx,
  account: string,
  domain: string,
): Promise<DomainStatus> {
  requireOwner(ctx);
  return checkIdentityForAccount(ctx, account, domain);
}

/** Internal: after authorization, shared by the Owner and member entry points. */
export async function checkIdentityForAccount(
  ctx: Ctx,
  account: string,
  domain: string,
): Promise<DomainStatus> {
  const fields = await fieldsOf(ctx, account);
  const expired = await expireClaims(ctx, fields, expiry(ctx), account);
  // a claim that is over, and that SES could not remove yet, answers as an unknown domain does
  if (expired.has(domain)) throw refused('notFound');
  return run(() => checkIdentity(ctx.app, fields, account, domain));
}

/**
 * Remove the account's `domain` at Amazon SES while it is not verified (a typo is not stuck for
 * good). Only an identity set up for this account, never a verified one or the service's own. An
 * Owner's action: audited.
 */
export async function removeDomainIdentity(
  ctx: Ctx,
  account: string,
  domain: string,
): Promise<void> {
  requireOwner(ctx);
  return removeIdentityForAccount(ctx, account, domain);
}

/** Internal: after authorization, shared by the Owner and member entry points. */
export async function removeIdentityForAccount(
  ctx: Ctx,
  account: string,
  domain: string,
  memberId?: string,
): Promise<void> {
  const fields = await fieldsOf(ctx, account);
  await run(() => removeIdentity(ctx.app, fields, account, domain));
  await forgetClaim(ctx, account, domain);
  await audit(ctx, 'remove', account, domain, memberId);
}
