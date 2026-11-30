import { type App, domainOfAddress, fromAddress, type ServiceFields } from '@buffcore/server';
import { call, jsonOf } from './ses-call.ts';
import { allDomains, claim } from './ses-claims.ts';
import { SesCallError, type SesFailure } from './ses-errors.ts';
import { arnParts, associate, ensureTenant, resourceArn, tenantName } from './ses-tenant.ts';

/**
 * Domain identities at SES for an account (docs/plans/ses-email.md, slice 3). An identity belongs
 * to the account whose tenant it is associated with: that association is the one record of
 * ownership, so nothing is stored here.
 *
 * UNVERIFIED against AWS's documentation (written from memory, no AWS access): `POST
 * /v2/email/tenants/resources/list` with a `Filter` of `RESOURCE_TYPE` and the answer's
 * `TenantResources[].ResourceArn`, `AlreadyExistsException` and `NotFoundException`, and the
 * identity read's `DkimAttributes`, `MailFromAttributes` and `VerificationStatus` names (the rest,
 * create, get, delete and mail-from, are the documented v2 identity calls).
 */
export const IDENTITIES_MAX = 20;
export const SMALL = 64 * 1024;
const PAGE = 100;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const TOKEN = /^[a-z0-9]{16,64}$/;
/** Where SES says its DKIM records point: lower-case labels under amazonses.com, nothing else. */
const ZONE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){1,4}amazonses\.com$/;
/** What a record may hold on screen: letters, digits and the few marks DNS values here use. */
const SHOWN = /^[A-Za-z0-9._=: ~-]{1,255}$/;

export type DnsRecord = { type: 'CNAME' | 'MX' | 'TXT'; name: string; value: string };
export type DomainIdentity = { domain: string; records: DnsRecord[] };
export type DomainStatus = {
  status: 'pending' | 'verified' | 'failed';
  missing: ('dkim' | 'mailFrom')[];
};

/** Why an identity call was refused: a closed set, never SES's own words. */
export type IdentityReason =
  | 'domain'
  | 'own'
  | 'mailFrom'
  | 'taken'
  | 'overlap'
  | 'verified'
  | 'tooMany'
  | 'limit'
  | 'notFound'
  | 'unexpected'
  | 'failed';

export class IdentityRefusal extends Error {
  readonly reason: IdentityReason;
  /** For `failed`: which of slice 1's classes SES's refusal was. */
  readonly failure?: SesFailure;

  constructor(reason: IdentityReason, failure?: SesFailure) {
    super(reason);
    this.name = 'IdentityRefusal';
    this.reason = reason;
    if (failure) this.failure = failure;
  }
}

/** A domain as a product names it: at least two lower-case ASCII labels, no `xn--`, no dot at the end. */
export function checkDomain(domain: unknown): string {
  if (
    typeof domain !== 'string' ||
    domain.length < 4 ||
    domain.length > 253 ||
    !DOMAIN.test(domain) ||
    domain.split('.').some((label) => label.startsWith('xn--'))
  ) {
    throw new IdentityRefusal('domain');
  }
  return domain;
}

export const failed = (error: unknown): IdentityRefusal =>
  error instanceof IdentityRefusal
    ? error
    : new IdentityRefusal('failed', error instanceof SesCallError ? error.failure : 'other');

/** The domains of the account's tenant's identities, and whether there are more than one page. */
export async function owned(
  app: Pick<App, 'http'>,
  fields: ServiceFields,
  account: string,
): Promise<{ domains: Set<string>; more: boolean }> {
  const res = await call(app, fields, {
    method: 'POST',
    path: '/v2/email/tenants/resources/list',
    body: {
      TenantName: tenantName(account),
      PageSize: PAGE,
      Filter: { RESOURCE_TYPE: 'EMAIL_IDENTITY' },
    },
    max: SMALL,
    tolerate: ['NotFoundException'],
  });
  if (res.tolerated) return { domains: new Set(), more: false };
  const body = jsonOf<{ TenantResources?: unknown; NextToken?: unknown } | null>(res);
  const domains = new Set<string>();
  for (const item of Array.isArray(body?.TenantResources) ? body.TenantResources : []) {
    const arn = (item as { ResourceArn?: unknown } | null)?.ResourceArn;
    const name = typeof arn === 'string' ? /:identity\/([a-z0-9.-]+)$/.exec(arn)?.[1] : undefined;
    if (name) domains.add(name);
  }
  return { domains, more: typeof body?.NextToken === 'string' && body.NextToken !== '' };
}

export type Read = {
  DkimAttributes?: { Tokens?: unknown; Status?: unknown; SigningHostedZone?: unknown };
  MailFromAttributes?: { MailFromDomain?: unknown; MailFromDomainStatus?: unknown };
  VerificationStatus?: unknown;
  VerifiedForSendingStatus?: unknown;
};

export async function read(
  app: Pick<App, 'http'>,
  fields: ServiceFields,
  domain: string,
): Promise<Read> {
  const res = await call(app, fields, {
    method: 'GET',
    path: `/v2/email/identities/${domain}`,
    max: SMALL,
  });
  return jsonOf<Read | null>(res) ?? {};
}

/**
 * The records to show, from what SES says the identity holds and the checked region. A DKIM zone
 * or token that is not of the expected shape fails the call: it is never shown. The domain's own
 * receiving MX is not among them (inbound mail is a later slice, and publishing one would move
 * the domain's existing mail to SES).
 */
function recordsOf(domain: string, region: string, identity: Read): DnsRecord[] {
  const tokens = identity.DkimAttributes?.Tokens;
  if (
    !Array.isArray(tokens) ||
    tokens.length === 0 ||
    tokens.length > 5 ||
    !tokens.every((t) => typeof t === 'string' && TOKEN.test(t))
  ) {
    throw new IdentityRefusal('unexpected');
  }
  // AWS does not always name a zone: then the usual one; a zone that is named must be of shape
  const named = identity.DkimAttributes?.SigningHostedZone;
  const zone = named === undefined || named === null ? 'dkim.amazonses.com' : named;
  if (typeof zone !== 'string' || !ZONE.test(zone)) throw new IdentityRefusal('unexpected');
  const records: DnsRecord[] = (tokens as string[]).map((t) => ({
    type: 'CNAME',
    name: `${t}._domainkey.${domain}`,
    value: `${t}.${zone}`,
  }));
  const from = identity.MailFromAttributes?.MailFromDomain;
  if (typeof from === 'string' && from.endsWith(`.${domain}`) && DOMAIN.test(from)) {
    records.push(
      { type: 'MX', name: from, value: `10 feedback-smtp.${region}.amazonses.com` },
      { type: 'TXT', name: from, value: 'v=spf1 include:amazonses.com ~all' },
    );
  }
  if (!records.every((r) => SHOWN.test(r.name) && SHOWN.test(r.value))) {
    throw new IdentityRefusal('unexpected');
  }
  return records;
}

/**
 * Set up `domain` for `account`: its tenant, the identity (Easy DKIM) and, when asked for, a custom
 * MAIL FROM subdomain; the records to show come back as plain data. Asking again is safe.
 */
export async function createIdentity(
  app: Pick<App, 'http'>,
  fields: ServiceFields,
  account: string,
  domain: string,
  mailFromLabel?: string,
  /** Set to `created` as soon as this call made the identity (not when it was already the account's). */
  track?: { created: boolean },
): Promise<DomainIdentity> {
  checkDomain(domain);
  if (domain === domainOfAddress(fromAddress(fields.from ?? ''))) throw new IdentityRefusal('own');
  if (mailFromLabel !== undefined && !LABEL.test(mailFromLabel)) {
    throw new IdentityRefusal('mailFrom');
  }
  const region = fields.region ?? '';
  try {
    const parts = arnParts(await ensureTenant(app, fields, account), region);
    if (!parts) throw new IdentityRefusal('unexpected');
    const mine = await owned(app, fields, account);
    const ownDomain = domainOfAddress(fromAddress(fields.from ?? ''));
    if (!mine.domains.has(domain)) {
      // a domain the same as, under or above one that is not this account's (the service's own
      // among them) is not ours to set up
      const everyone = await allDomains(app, fields);
      if (!everyone) throw new IdentityRefusal('tooMany');
      const others = new Set([...everyone].filter((d) => !mine.domains.has(d)));
      others.add(ownDomain);
      const claimed = claim(domain, others);
      if (claimed !== 'free') throw new IdentityRefusal(claimed);
      const count = [...mine.domains].filter((d) => d !== ownDomain).length;
      if (mine.more || count >= IDENTITIES_MAX) throw new IdentityRefusal('limit');
      const made = await call(app, fields, {
        method: 'POST',
        path: '/v2/email/identities',
        body: { EmailIdentity: domain },
        max: SMALL,
        tolerate: ['AlreadyExistsException'],
      });
      // SES has one identity per domain: one that is not in this tenant is not ours to use
      if (made.tolerated) throw new IdentityRefusal('taken');
      try {
        await associate(app, fields, account, resourceArn(parts, region, 'identity', domain));
      } catch (error) {
        // no identity is left that no account owns
        await call(app, fields, {
          method: 'DELETE',
          path: `/v2/email/identities/${domain}`,
          max: SMALL,
        }).catch(() => undefined);
        throw error;
      }
      if (track) track.created = true;
    }
    if (mailFromLabel !== undefined) {
      await call(app, fields, {
        method: 'PUT',
        path: `/v2/email/identities/${domain}/mail-from`,
        body: {
          MailFromDomain: `${mailFromLabel}.${domain}`,
          BehaviorOnMxFailure: 'USE_DEFAULT_VALUE',
        },
        max: SMALL,
      });
    }
    return { domain, records: recordsOf(domain, region, await read(app, fields, domain)) };
  } catch (error) {
    throw failed(error);
  }
}

const SUCCESS = 'SUCCESS';
const FAILURE = 'FAILED';

/** An identity's status from SES's own statuses, and what is still missing. */
function statusOf(identity: Read): DomainStatus {
  const dkim = identity.DkimAttributes?.Status;
  const mailFrom = identity.MailFromAttributes?.MailFromDomain
    ? identity.MailFromAttributes.MailFromDomainStatus
    : SUCCESS;
  const verified =
    identity.VerificationStatus === SUCCESS || identity.VerifiedForSendingStatus === true;
  const missing: DomainStatus['missing'] = [
    ...(dkim === SUCCESS ? [] : (['dkim'] as const)),
    ...(mailFrom === SUCCESS ? [] : (['mailFrom'] as const)),
  ];
  if (identity.VerificationStatus === FAILURE || dkim === FAILURE || mailFrom === FAILURE) {
    return { status: 'failed', missing };
  }
  return { status: verified && missing.length === 0 ? 'verified' : 'pending', missing };
}

/** `pending`, `verified` or `failed` for an identity of this account's, and what is still missing. */
export async function checkIdentity(
  app: Pick<App, 'http'>,
  fields: ServiceFields,
  account: string,
  domain: string,
): Promise<DomainStatus> {
  checkDomain(domain);
  try {
    if (!(await owned(app, fields, account)).domains.has(domain)) {
      throw new IdentityRefusal('notFound');
    }
    return statusOf(await read(app, fields, domain));
  } catch (error) {
    throw failed(error);
  }
}
