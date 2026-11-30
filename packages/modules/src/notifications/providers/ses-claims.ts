import type { App, ServiceFields } from '@buffcore/server';
import { call, jsonOf } from './ses-call.ts';

/**
 * Whom a domain already belongs to at SES (docs/plans/ses-email.md, slice 3). SES has one
 * identity per domain in an AWS account, but nothing there says which of our accounts made it, and
 * a customer who sets up `shop.example.com` or `example.com` beside another's `example.com` could
 * send as it, so a domain that is the same as, under, or above another account's is refused.
 */
const LIST_MAX = 1024 * 1024;
const PAGE_SIZE = 1000;
const MAX_PAGES = 5;

/**
 * Every domain identity in the AWS account, whatever its status (read now, never cached); none
 * when there are more than five pages, so not all were read.
 */
export async function allDomains(
  app: Pick<App, 'http'>,
  fields: ServiceFields,
): Promise<Set<string> | undefined> {
  const names = new Set<string>();
  let token: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = [token ? `NextToken=${encodeURIComponent(token)}` : '', `PageSize=${PAGE_SIZE}`]
      .filter(Boolean)
      .join('&');
    const res = await call(app, fields, {
      method: 'GET',
      path: '/v2/email/identities',
      query,
      max: LIST_MAX,
    });
    const body = jsonOf<{ EmailIdentities?: unknown; NextToken?: unknown } | null>(res);
    for (const item of Array.isArray(body?.EmailIdentities) ? body.EmailIdentities : []) {
      const { IdentityType, IdentityName } = (item ?? {}) as Record<string, unknown>;
      if (IdentityType === 'DOMAIN' && typeof IdentityName === 'string') {
        names.add(IdentityName.toLowerCase());
      }
    }
    token = typeof body?.NextToken === 'string' && body.NextToken ? body.NextToken : undefined;
    if (!token) return names;
  }
  return undefined;
}

/** How `domain` stands against the domains that are not this account's. */
export function claim(domain: string, others: ReadonlySet<string>): 'free' | 'taken' | 'overlap' {
  if (others.has(domain)) return 'taken';
  for (const other of others) {
    if (domain.endsWith(`.${other}`) || other.endsWith(`.${domain}`)) return 'overlap';
  }
  return 'free';
}
