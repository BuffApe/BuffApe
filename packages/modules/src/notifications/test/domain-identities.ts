import { fakeHttp, type HttpRequest } from '@buffcore/server';

export const FIELDS = {
  region: 'us-east-1',
  accessKeyId: 'FAKESESKEY0123456789',
  secretAccessKey: 'fake-ses-secret-0123456789/abcdefghijklmnopqrstu',
  from: 'hello@example.test',
};
const ARN = 'arn:aws:ses:us-east-1:123456789012';
export const tenantArn = (accountId: string) => `${ARN}:tenant/bc-${accountId}/tn-0123456789abcdef`;
export const DOMAIN = 'shop.test';
/** The domains the double answers reads, mail-from and removals for. */
export const DOMAINS = [
  DOMAIN,
  'sub.shop.test',
  'other.test',
  'sub.other.test',
  'third.test',
  'trigger.test',
  ...Array.from({ length: 21 }, (_, i) => `domain${i}.test`),
];
const TOKEN = 'abcdefghijklmnopqrstuvwxyz012345';
const EMAIL = 'https://email.us-east-1.amazonaws.com/v2/email';

type Routes = NonNullable<Parameters<typeof fakeHttp>[0]>;
type Identity = { tenant?: string; verified?: boolean; mailFrom?: string };
const bodyOf = (req: HttpRequest): Record<string, string> =>
  JSON.parse(typeof req.body === 'string' ? req.body : '{}');

/** An SES double with one global set of domains and separate lists of tenant associations. */
export function sesIdentities() {
  const identities = new Map<string, Identity>();
  const state = {
    createFailure: undefined as string | undefined,
    readFailure: undefined as string | undefined,
    removeFailure: undefined as string | undefined,
    echoed: '',
    /** Domains whose removal SES refuses. */
    stuck: new Set<string>(),
    /** While it says true, the listing of every identity has no end (more pages than are read). */
    crowded: undefined as (() => boolean) | undefined,
  };
  const failure = (type: string) => ({
    status: 400,
    headers: { 'x-amzn-errortype': type, 'x-amzn-requestid': state.echoed },
    body: { message: state.echoed },
  });
  const listing = () => ({
    body: {
      EmailIdentities: [...identities.keys()].map((IdentityName) => ({
        IdentityType: 'DOMAIN',
        IdentityName,
      })),
      ...(state.crowded?.() ? { NextToken: 'more' } : {}),
    },
  });
  const domainRoutes = (domain: string): Routes => ({
    [`PUT ${EMAIL}/identities/${domain}/mail-from`]: (req) => {
      const identity = identities.get(domain);
      if (!identity) return failure('NotFoundException');
      identity.mailFrom = bodyOf(req).MailFromDomain;
      return { body: {} };
    },
    [`GET ${EMAIL}/identities/${domain}`]: () => {
      if (state.readFailure) return failure(state.readFailure);
      const identity = identities.get(domain);
      if (!identity) return failure('NotFoundException');
      const status = identity.verified ? 'SUCCESS' : 'PENDING';
      return {
        body: {
          VerificationStatus: status,
          DkimAttributes: { Status: status, Tokens: [TOKEN] },
          ...(identity.mailFrom
            ? {
                MailFromAttributes: {
                  MailFromDomain: identity.mailFrom,
                  MailFromDomainStatus: status,
                },
              }
            : {}),
        },
      };
    },
    [`DELETE ${EMAIL}/identities/${domain}`]: () => {
      if (state.removeFailure) return failure(state.removeFailure);
      if (state.stuck.has(domain)) return failure('AccessDeniedException');
      identities.delete(domain);
      return { body: {} };
    },
  });
  const http = fakeHttp({
    [`POST ${EMAIL}/tenants`]: (req) => ({
      body: { TenantArn: tenantArn(bodyOf(req).TenantName?.slice(3) ?? '') },
    }),
    [`POST ${EMAIL}/tenants/resources`]: (req) => {
      const { TenantName, ResourceArn } = bodyOf(req);
      const identity = identities.get(ResourceArn?.split('/').at(-1) ?? '');
      if (identity) identity.tenant = TenantName;
      return { body: {} };
    },
    [`POST ${EMAIL}/tenants/resources/list`]: (req) => ({
      body: {
        TenantResources: [...identities]
          .filter(([, identity]) => identity.tenant === bodyOf(req).TenantName)
          .map(([domain]) => ({ ResourceArn: `${ARN}:identity/${domain}` })),
      },
    }),
    [`GET ${EMAIL}/identities?PageSize=1000`]: () => listing(),
    [`GET ${EMAIL}/identities?NextToken=more&PageSize=1000`]: () => listing(),
    [`POST ${EMAIL}/identities`]: (req) => {
      if (state.createFailure) return failure(state.createFailure);
      const domain = bodyOf(req).EmailIdentity ?? '';
      if (identities.has(domain)) return failure('AlreadyExistsException');
      identities.set(domain, {});
      return { body: {} };
    },
    ...Object.assign({}, ...DOMAINS.map((domain) => domainRoutes(domain))),
  });
  return { http, identities, state };
}
