import {
  ACCOUNT_ID,
  type App,
  domainOfAddress,
  fromAddress,
  type ServiceFields,
} from '@buffcore/server';
import { call, jsonOf } from './ses-call.ts';

/**
 * One SES tenant per account (docs/plans/ses-email.md, slice 3), made on the account's first send.
 *
 * UNVERIFIED against AWS's documentation (written from memory, no AWS access): the paths below
 * (`POST /v2/email/tenants`, `/tenants/get`, `/tenants/resources`), the `TenantName` on a send,
 * the answer's `TenantArn` and its shape (`arn:<partition>:ses:<region>:<account>:tenant/...`),
 * the error type `AlreadyExistsException` for an existing tenant or association, the resource ARN
 * shapes (`.../identity/<domain>`, `.../configuration-set/<name>`), and whether SES needs the
 * identity and configuration set associated with a tenant before it may send from them.
 */
const SMALL = 16 * 1024;
const EXISTS = ['AlreadyExistsException'] as const;
/** How long "this tenant is made" is believed: a tenant deleted at SES is made again after it. */
export const TENANT_CACHE_MS = 10 * 60_000;

/** The tenant's name for an account: one to one, and never shaped by a caller. */
export function tenantName(account: string): string {
  if (!ACCOUNT_ID.test(account)) throw new Error('Email account must be an account ID');
  return `bc-${account}`;
}

/** A tenant ARN's parts, only when it is in the configured region (else it is not ours to use). */
export function arnParts(
  arn: unknown,
  region: string,
): { partition: string; account: string } | undefined {
  const m =
    typeof arn === 'string'
      ? /^arn:(aws|aws-cn|aws-us-gov):ses:([a-z0-9-]+):(\d{12}):tenant\/[\w-]{1,64}(?:\/[\w-]{1,64}){0,3}$/.exec(
          arn,
        )
      : null;
  return m && m[2] === region ? { partition: m[1] ?? '', account: m[3] ?? '' } : undefined;
}

/** The ARN of a resource in the tenant's own AWS account and region. */
export const resourceArn = (
  parts: { partition: string; account: string },
  region: string,
  kind: 'identity' | 'configuration-set',
  name: string,
) => `arn:${parts.partition}:ses:${region}:${parts.account}:${kind}/${name}`;

/** Associate one resource with a tenant; "already associated" is success. */
export async function associate(
  app: Pick<App, 'http'>,
  fields: ServiceFields,
  account: string,
  arn: string,
): Promise<void> {
  await call(app, fields, {
    method: 'POST',
    path: '/v2/email/tenants/resources',
    body: { TenantName: tenantName(account), ResourceArn: arn },
    max: SMALL,
    tolerate: EXISTS,
  });
}

/** The tenant's ARN: made now, or read when SES says it exists. */
async function makeTenant(
  app: Pick<App, 'http'>,
  fields: ServiceFields,
  account: string,
): Promise<string> {
  const TenantName = tenantName(account);
  const region = fields.region ?? '';
  const made = await call(app, fields, {
    method: 'POST',
    path: '/v2/email/tenants',
    body: { TenantName },
    max: SMALL,
    tolerate: EXISTS,
  });
  const res = made.tolerated
    ? await call(app, fields, {
        method: 'POST',
        path: '/v2/email/tenants/get',
        body: { TenantName },
        max: SMALL,
      })
    : made;
  const body = jsonOf<{ TenantArn?: unknown; Tenant?: { TenantArn?: unknown } } | null>(res);
  const arn = body?.TenantArn ?? body?.Tenant?.TenantArn;
  const parts = arnParts(arn, region);
  if (typeof arn !== 'string' || !parts) {
    throw new Error('Amazon SES answered with a tenant this code does not recognise');
  }
  // what a tenant sends from: the service's configuration set and its from address's domain
  const own: [string, string][] = [];
  if (fields.configurationSet) {
    own.push(['configuration-set', fields.configurationSet]);
  }
  own.push(['identity', domainOfAddress(fromAddress(fields.from ?? ''))]);
  for (const [kind, name] of own) {
    try {
      await associate(app, fields, account, resourceArn(parts, region, kind as 'identity', name));
    } catch (error) {
      throw new Error(
        `The service's ${kind === 'identity' ? 'from domain (it must be a verified domain identity, not only an address)' : 'configuration set'} could not be associated with the tenant: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }
  return arn;
}

const cache = new WeakMap<object, Map<string, { at: number; arn: Promise<string> }>>();
const keyOf = (fields: ServiceFields, account: string) =>
  `${fields.region}|${fields.accessKeyId}|${account}`;

/**
 * The account's tenant ARN, made at SES if this app has not made it in the last 10 minutes. Sends
 * at the same time share one attempt; a failed attempt is forgotten at once.
 */
export function ensureTenant(
  app: Pick<App, 'http'>,
  fields: ServiceFields,
  account: string,
): Promise<string> {
  const key = keyOf(fields, account);
  const mine = cache.get(app) ?? new Map();
  cache.set(app, mine);
  const hit = mine.get(key);
  if (hit && Date.now() - hit.at < TENANT_CACHE_MS) return hit.arn;
  const entry = { at: Date.now(), arn: makeTenant(app, fields, account) };
  mine.set(key, entry);
  entry.arn.catch(() => {
    if (mine.get(key) === entry) mine.delete(key);
  });
  return entry.arn;
}

/** SES no longer knows this tenant: make it again on the next send. */
export function forgetTenant(app: Pick<App, 'http'>, fields: ServiceFields, account: string): void {
  cache.get(app)?.delete(keyOf(fields, account));
}
