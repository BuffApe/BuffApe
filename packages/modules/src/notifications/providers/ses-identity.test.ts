import { fakeHttp, type HttpRequest, type OutgoingMail } from '@buffcore/server';

type Reply = NonNullable<Parameters<typeof fakeHttp>[0]>[string];

import { afterEach, describe, expect, it, vi } from 'vitest';
import { DOMAINS_CACHE_MS, ses } from './ses.ts';
import {
  checkDomain,
  checkIdentity,
  createIdentity,
  IDENTITIES_MAX,
  IdentityRefusal,
} from './ses-identity.ts';
import { removeIdentity } from './ses-identity-remove.ts';

/** Made-up credentials and ids: no AWS account issued them. */
const SECRET = 'made-up-secret-0123456789/abcdefghijklmnopqrstu';
const KEY_ID = 'MADEUPKEYID0123456789';
const ACCOUNT = '0193a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
const fields = {
  region: 'us-east-1',
  accessKeyId: KEY_ID,
  secretAccessKey: SECRET,
  from: 'Test <hello@example.test>',
};
const HOST = 'https://email.us-east-1.amazonaws.com';
const TENANT = `POST ${HOST}/v2/email/tenants`;
const ASSOCIATE = `POST ${HOST}/v2/email/tenants/resources`;
const RESOURCES = `POST ${HOST}/v2/email/tenants/resources/list`;
const IDENTITIES = `POST ${HOST}/v2/email/identities`;
const LIST = `GET ${HOST}/v2/email/identities?PageSize=1000`;
/** Where SES says DKIM points for this identity: not always dkim.amazonses.com. */
const ZONE = 'dkim.eu-test-1.amazonses.com';
const everyone = (...domains: string[]) => ({
  status: 200,
  body: { EmailIdentities: domains.map((d) => ({ IdentityType: 'DOMAIN', IdentityName: d })) },
});
const SEND = `POST ${HOST}/v2/email/outbound-emails`;
const DOMAIN = 'shop.test';
const identityUrl = (domain: string) => `${HOST}/v2/email/identities/${domain}`;
const TENANT_ARN = `arn:aws:ses:us-east-1:123456789012:tenant/bc-${ACCOUNT}/tn-0123456789abcdef`;
const arnOf = (domain: string) => `arn:aws:ses:us-east-1:123456789012:identity/${domain}`;
const TOKENS = [
  'abcdefghijklmnopqrstuvwxyz012345',
  'bcdefghijklmnopqrstuvwxyz0123456',
  'cdefghijklmnopqrstuvwxyz01234567',
];
const ok = { status: 200, body: {} };
const read = (extra: object = {}) => ({
  status: 200,
  body: {
    VerificationStatus: 'PENDING',
    DkimAttributes: { Status: 'PENDING', Tokens: TOKENS, SigningHostedZone: ZONE },
    ...extra,
  },
});
const resources = (...domains: string[]) => ({
  status: 200,
  body: {
    TenantResources: domains.map((d) => ({
      ResourceType: 'EMAIL_IDENTITY',
      ResourceArn: arnOf(d),
    })),
  },
});
const refusedBy = (type: string, status = 400) => ({
  status,
  headers: { 'x-amzn-errortype': type, 'x-amzn-requestid': 'req-1' },
  body: { message: 'SES said something about hello@example.test and shop.test' },
});

/** The calls every create makes before it reaches the identity: the tenant and what it sends from. */
const base = {
  [TENANT]: { status: 200, body: { TenantArn: TENANT_ARN } },
  [ASSOCIATE]: ok,
};

afterEach(() => vi.restoreAllMocks());

const urls = (http: { calls: HttpRequest[] }) => http.calls.map((c) => `${c.method} ${c.url}`);
const body = (call: HttpRequest | undefined) => JSON.parse(String(call?.body));
/** What a refusal carries: only its reason (and class), never a credential or what SES wrote. */
async function refusal(run: Promise<unknown>): Promise<IdentityRefusal> {
  const error = await run.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(IdentityRefusal);
  const text =
    JSON.stringify(error) + String((error as Error).message) + String((error as Error).stack);
  for (const secret of [SECRET, KEY_ID, 'hello@example.test', 'something about']) {
    expect(text).not.toContain(secret);
  }
  return error as IdentityRefusal;
}

describe('a domain', () => {
  it('is two or more lower-case ASCII labels', () => {
    for (const ok of ['shop.test', 'mail.shop.example.com', 'a-b.co', 'x1.io']) {
      expect(checkDomain(ok)).toBe(ok);
    }
  });

  it.each([
    'Shop.test',
    'shop.test.',
    '.shop.test',
    'localhost',
    'shop',
    '127.0.0.1',
    '1.2.3.4',
    'shop.123',
    'shop .test',
    'shop_a.test',
    '-shop.test',
    'shop-.test',
    'shöp.test',
    'xn--shp-lna.test',
    'ok.xn--p1ai',
    'a..test',
    'shop.test/x',
    'shop.test\n',
    `${'a'.repeat(64)}.test`,
    `${'a.'.repeat(130)}test`,
    '',
    7,
  ])('is refused, not fixed up: %j', async (domain) => {
    const http = fakeHttp({});
    const error = await refusal(createIdentity({ http }, fields, ACCOUNT, domain as string));
    expect(error.reason).toBe('domain');
    await refusal(checkIdentity({ http }, fields, ACCOUNT, domain as string));
    expect(http.calls).toEqual([]);
  });

  it("cannot be the service's own domain", async () => {
    const http = fakeHttp({});
    expect((await refusal(createIdentity({ http }, fields, ACCOUNT, 'example.test'))).reason).toBe(
      'own',
    );
    expect(http.calls).toEqual([]);
  });
});

describe('createIdentity', () => {
  const happy = (over: Record<string, unknown> = {}) => ({
    ...base,
    [RESOURCES]: resources(),
    [LIST]: everyone('someone.test'),
    [IDENTITIES]: { status: 200, body: { DkimAttributes: { Tokens: TOKENS } } },
    [`GET ${identityUrl(DOMAIN)}`]: read(),
    ...over,
  });

  it('makes the tenant, the identity and its association, and returns the records to show', async () => {
    const http = fakeHttp(happy());
    const made = await createIdentity({ http }, fields, ACCOUNT, DOMAIN);
    expect(urls(http)).toEqual([
      TENANT,
      ASSOCIATE,
      RESOURCES,
      LIST,
      IDENTITIES,
      ASSOCIATE,
      `GET ${identityUrl(DOMAIN)}`,
    ]);
    expect(body(http.calls[2])).toEqual({
      TenantName: `bc-${ACCOUNT}`,
      PageSize: 100,
      Filter: { RESOURCE_TYPE: 'EMAIL_IDENTITY' },
    });
    expect(body(http.calls[4])).toEqual({ EmailIdentity: DOMAIN });
    expect(body(http.calls[5])).toEqual({
      TenantName: `bc-${ACCOUNT}`,
      ResourceArn: arnOf(DOMAIN),
    });
    expect(made).toEqual({
      domain: DOMAIN,
      records: [
        ...TOKENS.map((t) => ({
          type: 'CNAME',
          name: `${t}._domainkey.${DOMAIN}`,
          value: `${t}.${ZONE}`,
        })),
      ],
    });
    // signed, never followed, one try
    for (const call of http.calls) {
      expect(call).toMatchObject({ retries: 0, redirect: 'error' });
      expect(JSON.stringify(call)).not.toContain(SECRET);
    }
  });

  it('adds a custom MAIL FROM subdomain when asked, and shows its MX and SPF records', async () => {
    const http = fakeHttp(
      happy({
        [`PUT ${identityUrl(DOMAIN)}/mail-from`]: ok,
        [`GET ${identityUrl(DOMAIN)}`]: read({
          MailFromAttributes: {
            MailFromDomain: `bounce.${DOMAIN}`,
            MailFromDomainStatus: 'PENDING',
          },
        }),
      }),
    );
    const made = await createIdentity({ http }, fields, ACCOUNT, DOMAIN, 'bounce');
    const put = http.calls.find((c) => c.method === 'PUT');
    expect(body(put)).toEqual({
      MailFromDomain: `bounce.${DOMAIN}`,
      BehaviorOnMxFailure: 'USE_DEFAULT_VALUE',
    });
    expect(made.records.slice(3)).toEqual([
      { type: 'MX', name: `bounce.${DOMAIN}`, value: '10 feedback-smtp.us-east-1.amazonses.com' },
      { type: 'TXT', name: `bounce.${DOMAIN}`, value: 'v=spf1 include:amazonses.com ~all' },
    ]);
    // never the domain's own receiving MX: inbound mail is a later slice
    expect(made.records.some((r) => r.name === DOMAIN)).toBe(false);
  });

  it.each(['', 'a.b', 'Bounce', '-x', 'x-', 'a b', 'x'.repeat(64), 'a/b'])(
    'refuses the MAIL FROM label %j before any call',
    async (label) => {
      const http = fakeHttp(happy());
      expect((await refusal(createIdentity({ http }, fields, ACCOUNT, DOMAIN, label))).reason).toBe(
        'mailFrom',
      );
      expect(http.calls).toEqual([]);
    },
  );

  it('is safe to ask again: a domain already in the account tenant is not created again', async () => {
    const http = fakeHttp(happy({ [RESOURCES]: resources(DOMAIN) }));
    const made = await createIdentity({ http }, fields, ACCOUNT, DOMAIN);
    expect(urls(http)).not.toContain(IDENTITIES);
    expect(made.records).toHaveLength(3);
  });

  it('refuses a domain that exists at SES but is not in this tenant, as one plain sentence, and takes nothing over', async () => {
    const http = fakeHttp(happy({ [IDENTITIES]: refusedBy('AlreadyExistsException') }));
    const error = await refusal(createIdentity({ http }, fields, ACCOUNT, DOMAIN));
    expect(error.reason).toBe('taken');
    expect(error.failure).toBeUndefined();
    // not associated with this account, not deleted, not read
    expect(urls(http)).toEqual([TENANT, ASSOCIATE, RESOURCES, LIST, IDENTITIES]);
  });

  it('refuses the 21st domain of an account before any create, and counts only identities', async () => {
    const full = Array.from({ length: IDENTITIES_MAX }, (_, i) => `d${i}.test`);
    const http = fakeHttp(happy({ [RESOURCES]: resources(...full) }));
    expect((await refusal(createIdentity({ http }, fields, ACCOUNT, DOMAIN))).reason).toBe('limit');
    expect(urls(http)).not.toContain(IDENTITIES);
    // one fewer fits, and the service's own domain among them is not counted
    const room = fakeHttp(happy({ [RESOURCES]: resources(...full.slice(1), 'example.test') }));
    await createIdentity({ http: room }, fields, ACCOUNT, DOMAIN);
    expect(urls(room)).toContain(IDENTITIES);
    // a second page of resources counts as full
    const more = fakeHttp(
      happy({ [RESOURCES]: { status: 200, body: { TenantResources: [], NextToken: 'next' } } }),
    );
    expect((await refusal(createIdentity({ http: more }, fields, ACCOUNT, DOMAIN))).reason).toBe(
      'limit',
    );
  });

  it('deletes an identity it made when the association fails, so none is left that no account owns', async () => {
    let associations = 0;
    const http = fakeHttp(
      happy({
        [ASSOCIATE]: () => (++associations === 1 ? ok : refusedBy('NotFoundException', 404)),
        [`DELETE ${identityUrl(DOMAIN)}`]: ok,
      }),
    );
    const error = await refusal(createIdentity({ http }, fields, ACCOUNT, DOMAIN));
    expect(error.reason).toBe('failed');
    expect(urls(http).at(-1)).toBe(`DELETE ${identityUrl(DOMAIN)}`);
  });

  it('refuses tokens that are not DNS-safe or are missing, without echoing them', async () => {
    for (const Tokens of [
      [],
      undefined,
      ['short'],
      ['UPPERCASEUPPERCASEUPPERCASE12'],
      [`${TOKENS[0]}.evil.test`],
      'x',
    ]) {
      const http = fakeHttp(
        happy({
          [`GET ${identityUrl(DOMAIN)}`]: read({
            DkimAttributes: { Tokens, SigningHostedZone: ZONE },
          }),
        }),
      );
      expect((await refusal(createIdentity({ http }, fields, ACCOUNT, DOMAIN))).reason).toBe(
        'unexpected',
      );
    }
  });

  it.each([
    [429, 'ThrottlingException', 'throttled'],
    [403, 'AccessDeniedException', 'credentials'],
    [500, 'InternalFailure', 'other'],
    [400, 'LimitExceededException', 'quota'],
  ])(
    'maps a refusal (%i) to a closed class, not to what SES wrote',
    async (status, type, failure) => {
      const http = fakeHttp(happy({ [IDENTITIES]: refusedBy(type, status) }));
      const error = await refusal(createIdentity({ http }, fields, ACCOUNT, DOMAIN));
      expect(error).toMatchObject({ reason: 'failed', failure });
    },
  );

  it.each([
    'dkim.amazonses.com.evil.test',
    'evil.test',
    'amazonses.com',
    'DKIM.amazonses.com',
    'dkim.amazonses.com\n',
    'a b.amazonses.com',
    '<b>.amazonses.com',
    'dkim.amazonses.com/x',
    '',
    7,
  ])(
    'builds the DKIM value from the zone SES names, and refuses a zone of another shape: %j',
    async (zone) => {
      const http = fakeHttp(
        happy({
          [`GET ${identityUrl(DOMAIN)}`]: read({
            DkimAttributes: { Tokens: TOKENS, SigningHostedZone: zone },
          }),
        }),
      );
      expect((await refusal(createIdentity({ http }, fields, ACCOUNT, DOMAIN))).reason).toBe(
        'unexpected',
      );
    },
  );

  it('falls back to dkim.amazonses.com when SES names no zone, as AWS does not always', async () => {
    const http = fakeHttp(
      happy({
        [`GET ${identityUrl(DOMAIN)}`]: read({
          DkimAttributes: { Tokens: TOKENS, SigningHostedZone: null },
        }),
      }),
    );
    const { records } = await createIdentity({ http }, fields, ACCOUNT, DOMAIN);
    expect(records[0]?.value).toBe(`${TOKENS[0]}.dkim.amazonses.com`);
    const bare = fakeHttp(
      happy({
        [`GET ${identityUrl(DOMAIN)}`]: {
          status: 200,
          body: { DkimAttributes: { Tokens: TOKENS } },
        },
      }),
    );
    expect((await createIdentity({ http: bare }, fields, ACCOUNT, DOMAIN)).records[0]?.value).toBe(
      `${TOKENS[0]}.dkim.amazonses.com`,
    );
  });

  it('does not show a MAIL FROM name of another shape (markup, a line break)', async () => {
    const http = fakeHttp(
      happy({
        [`PUT ${identityUrl(DOMAIN)}/mail-from`]: ok,
        [`GET ${identityUrl(DOMAIN)}`]: read({
          MailFromAttributes: {
            MailFromDomain: `ba<d>.${DOMAIN}`,
            MailFromDomainStatus: 'PENDING',
          },
        }),
      }),
    );
    // a MAIL FROM name of another shape is simply not shown
    const made = await createIdentity({ http }, fields, ACCOUNT, DOMAIN, 'bounce');
    expect(made.records.every((r) => /^[A-Za-z0-9._=: ~-]+$/.test(r.name + r.value))).toBe(true);
    expect(made.records).toHaveLength(3);
  });

  describe("a domain that is another account's or the service's", () => {
    const create = (
      list: unknown,
      domain = DOMAIN,
      over: Record<string, unknown> = {},
      f = fields,
    ) => {
      const http = fakeHttp(happy({ [LIST]: list, ...over }));
      return { http, run: () => createIdentity({ http }, f, ACCOUNT, domain) };
    };

    it.each([
      ['the same domain', [DOMAIN], DOMAIN, 'taken'],
      ['a subdomain of it', [DOMAIN], `www.${DOMAIN}`, 'overlap'],
      ['a parent of it', [`www.${DOMAIN}`], DOMAIN, 'overlap'],
      ['a deeper subdomain of it', [DOMAIN], `a.b.${DOMAIN}`, 'overlap'],
      ["a subdomain of the service's own domain", [], 'mail.example.test', 'overlap'],
    ])('refuses %s, before any create', async (_name, list, domain, reason) => {
      const { http, run } = create(everyone(...list), domain);
      expect((await refusal(run())).reason).toBe(reason);
      expect(urls(http)).not.toContain(IDENTITIES);
    });

    it("refuses a parent of the service's own domain", async () => {
      const own = { ...fields, from: 'hello@mail.shop.test' };
      const { http, run } = create(everyone(), DOMAIN, {}, own);
      expect((await refusal(run())).reason).toBe('overlap');
      expect(urls(http)).not.toContain(IDENTITIES);
    });

    it('lets an unrelated name through, one that only ends with the same letters, and its own domains', async () => {
      // `myshop.test` is not under `shop.test`
      expect(await create(everyone(`my${DOMAIN}`)).run()).toMatchObject({ domain: DOMAIN });
      // the account's own sub-domain does not block its parent
      const mine = { [RESOURCES]: resources(`www.${DOMAIN}`) };
      expect(await create(everyone(`www.${DOMAIN}`), DOMAIN, mine).run()).toMatchObject({
        domain: DOMAIN,
      });
      // an address identity is not a domain claim
      const list = {
        status: 200,
        body: { EmailIdentities: [{ IdentityType: 'EMAIL_ADDRESS', IdentityName: 'a@shop.test' }] },
      };
      expect(await create(list).run()).toMatchObject({ domain: DOMAIN });
    });

    it('refuses when the account has more identities than five pages, as it cannot tell', async () => {
      const page = { status: 200, body: { EmailIdentities: [], NextToken: 'more' } };
      const http = fakeHttp(
        happy({
          [`GET ${HOST}/v2/email/identities?PageSize=1000`]: page,
          [`GET ${HOST}/v2/email/identities?NextToken=more&PageSize=1000`]: page,
        }),
      );
      expect((await refusal(createIdentity({ http }, fields, ACCOUNT, DOMAIN))).reason).toBe(
        'tooMany',
      );
      expect(urls(http)).not.toContain(IDENTITIES);
    });
  });

  it('is a plain failure when the tenant cannot be made', async () => {
    const http = fakeHttp({ [TENANT]: refusedBy('ThrottlingException', 429) });
    expect(await refusal(createIdentity({ http }, fields, ACCOUNT, DOMAIN))).toMatchObject({
      reason: 'failed',
      failure: 'throttled',
    });
  });
});

describe('checkIdentity', () => {
  const mine = (identity: unknown) => ({
    [RESOURCES]: resources(DOMAIN),
    [`GET ${identityUrl(DOMAIN)}`]: { status: 200, body: identity },
  });
  const status = async (identity: unknown) =>
    checkIdentity({ http: fakeHttp(mine(identity)) }, fields, ACCOUNT, DOMAIN);

  it.each([
    [
      'verified',
      { VerificationStatus: 'SUCCESS', DkimAttributes: { Status: 'SUCCESS' } },
      { status: 'verified', missing: [] },
    ],
    [
      'verified with a MAIL FROM that is verified too',
      {
        VerificationStatus: 'SUCCESS',
        DkimAttributes: { Status: 'SUCCESS' },
        MailFromAttributes: { MailFromDomain: `b.${DOMAIN}`, MailFromDomainStatus: 'SUCCESS' },
      },
      { status: 'verified', missing: [] },
    ],
    [
      'pending, DKIM missing',
      { VerificationStatus: 'PENDING', DkimAttributes: { Status: 'PENDING' } },
      { status: 'pending', missing: ['dkim'] },
    ],
    [
      'pending, only the MAIL FROM missing',
      {
        VerificationStatus: 'SUCCESS',
        DkimAttributes: { Status: 'SUCCESS' },
        MailFromAttributes: { MailFromDomain: `b.${DOMAIN}`, MailFromDomainStatus: 'PENDING' },
      },
      { status: 'pending', missing: ['mailFrom'] },
    ],
    [
      'a temporary failure is pending',
      { VerificationStatus: 'TEMPORARY_FAILURE', DkimAttributes: { Status: 'TEMPORARY_FAILURE' } },
      { status: 'pending', missing: ['dkim'] },
    ],
    [
      'failed, by the identity',
      { VerificationStatus: 'FAILED', DkimAttributes: { Status: 'SUCCESS' } },
      { status: 'failed', missing: [] },
    ],
    [
      'failed, by DKIM',
      { VerificationStatus: 'PENDING', DkimAttributes: { Status: 'FAILED' } },
      { status: 'failed', missing: ['dkim'] },
    ],
    [
      'failed, by the MAIL FROM',
      {
        VerificationStatus: 'SUCCESS',
        DkimAttributes: { Status: 'SUCCESS' },
        MailFromAttributes: { MailFromDomain: `b.${DOMAIN}`, MailFromDomainStatus: 'FAILED' },
      },
      { status: 'failed', missing: ['mailFrom'] },
    ],
    ['nothing known is pending', {}, { status: 'pending', missing: ['dkim'] }],
  ])('says %s', async (_name, identity, expected) => {
    expect(await status(identity)).toEqual(expected);
  });

  it('answers only for a domain of this account: another account, the console and none look the same', async () => {
    const http = fakeHttp({ [RESOURCES]: resources('other.test') });
    expect((await refusal(checkIdentity({ http }, fields, ACCOUNT, DOMAIN))).reason).toBe(
      'notFound',
    );
    // the tenant is not even there
    const none = fakeHttp({ [RESOURCES]: refusedBy('NotFoundException', 404) });
    expect((await refusal(checkIdentity({ http: none }, fields, ACCOUNT, DOMAIN))).reason).toBe(
      'notFound',
    );
    // nothing was read, and no tenant was made by asking
    expect(urls(http)).toEqual([RESOURCES]);
    expect(urls(none)).toEqual([RESOURCES]);
  });

  it('maps a refused read to a closed class', async () => {
    const http = fakeHttp({
      ...mine({}),
      [`GET ${identityUrl(DOMAIN)}`]: refusedBy('TooManyRequestsException', 429),
    });
    expect(await refusal(checkIdentity({ http }, fields, ACCOUNT, DOMAIN))).toMatchObject({
      reason: 'failed',
      failure: 'throttled',
    });
  });
});

describe('removeIdentity', () => {
  const DELETE = `DELETE ${identityUrl(DOMAIN)}`;
  const mine = (identity: unknown, over: Record<string, Reply> = {}) => ({
    [RESOURCES]: resources(DOMAIN),
    [`GET ${identityUrl(DOMAIN)}`]: { status: 200, body: identity },
    [DELETE]: ok,
    ...over,
  });

  it('removes a pending or failed identity of the account, so a typo is not stuck', async () => {
    for (const identity of [
      { VerificationStatus: 'PENDING', DkimAttributes: { Status: 'PENDING' } },
      { VerificationStatus: 'FAILED', DkimAttributes: { Status: 'FAILED' } },
    ]) {
      const http = fakeHttp(mine(identity));
      await removeIdentity({ http }, fields, ACCOUNT, DOMAIN);
      expect(urls(http)).toEqual([RESOURCES, `GET ${identityUrl(DOMAIN)}`, DELETE]);
    }
  });

  it("refuses a verified one, the service's own, one of another account and a bad name, deleting nothing", async () => {
    const verified = fakeHttp(
      mine({ VerificationStatus: 'SUCCESS', DkimAttributes: { Status: 'SUCCESS' } }),
    );
    expect(
      (await refusal(removeIdentity({ http: verified }, fields, ACCOUNT, DOMAIN))).reason,
    ).toBe('verified');
    const own = fakeHttp(mine({}, { [RESOURCES]: resources('example.test') }));
    expect(
      (await refusal(removeIdentity({ http: own }, fields, ACCOUNT, 'example.test'))).reason,
    ).toBe('own');
    const other = fakeHttp(mine({}, { [RESOURCES]: resources('other.test') }));
    expect((await refusal(removeIdentity({ http: other }, fields, ACCOUNT, DOMAIN))).reason).toBe(
      'notFound',
    );
    const bad = fakeHttp(mine({}));
    expect(
      (await refusal(removeIdentity({ http: bad }, fields, ACCOUNT, 'Shop.test'))).reason,
    ).toBe('domain');
    for (const http of [verified, own, other, bad]) {
      expect(urls(http)).not.toContain(DELETE);
    }
  });

  it('refuses an identity SES lists as verified for sending, whatever its DKIM or MAIL FROM says', async () => {
    for (const identity of [
      {
        VerificationStatus: 'SUCCESS',
        DkimAttributes: { Status: 'SUCCESS' },
        MailFromAttributes: { MailFromDomain: `b.${DOMAIN}`, MailFromDomainStatus: 'FAILED' },
      },
      { VerificationStatus: 'SUCCESS', DkimAttributes: { Status: 'PENDING' } },
      { VerificationStatus: 'PENDING', VerifiedForSendingStatus: true },
    ]) {
      const http = fakeHttp(mine(identity));
      expect((await refusal(removeIdentity({ http }, fields, ACCOUNT, DOMAIN))).reason).toBe(
        'verified',
      );
      expect(urls(http)).not.toContain(DELETE);
    }
  });

  it('treats an identity already gone as removed', async () => {
    const http = fakeHttp(mine({}, { [DELETE]: refusedBy('NotFoundException', 404) }));
    await removeIdentity({ http }, fields, ACCOUNT, DOMAIN);
  });
});

describe('a newly verified domain', () => {
  it('becomes sendable within slice 1 list cache: refused until it is read again, then sent', async () => {
    const mail: OutgoingMail = {
      to: 'reader@example.test',
      subject: 'Hi',
      html: '<p>Hi</p>',
      text: 'Hi',
      from: `news@${DOMAIN}`,
    };
    let verified = false;
    const http = fakeHttp({
      [LIST]: () => ({
        status: 200,
        body: {
          EmailIdentities: verified
            ? [
                {
                  IdentityType: 'DOMAIN',
                  IdentityName: DOMAIN,
                  VerificationStatus: 'SUCCESS',
                  SendingEnabled: true,
                },
              ]
            : [],
        },
      }),
      [SEND]: { status: 200, body: { MessageId: 'ses-msg-1' } },
    });
    const app = { http };
    const now = vi.spyOn(Date, 'now').mockReturnValue(5_000_000);
    await expect(ses.send(app, mail, fields)).rejects.toThrow('verified at the service');
    verified = true;
    // still the list read a moment ago
    await expect(ses.send(app, mail, fields)).rejects.toThrow('verified at the service');
    now.mockReturnValue(5_000_000 + DOMAINS_CACHE_MS);
    expect(await ses.send(app, mail, fields)).toBe('ses-msg-1');
  });
});
