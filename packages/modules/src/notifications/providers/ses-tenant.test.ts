import { fakeHttp, type HttpRequest, type OutgoingMail } from '@buffcore/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ses } from './ses.ts';
import { TENANT_CACHE_MS, tenantName } from './ses-tenant.ts';

/** Made-up credentials and ids: no AWS account issued them. */
const SECRET = 'made-up-secret-0123456789/abcdefghijklmnopqrstu';
const KEY_ID = 'MADEUPKEYID0123456789';
const ACCOUNT = '0193a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
const OTHER = '0193a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2c';
const fields = {
  region: 'us-east-1',
  accessKeyId: KEY_ID,
  secretAccessKey: SECRET,
  from: 'Test <hello@example.test>',
};
const HOST = 'https://email.us-east-1.amazonaws.com';
const SEND = `POST ${HOST}/v2/email/outbound-emails`;
const CREATE = `POST ${HOST}/v2/email/tenants`;
const GET = `POST ${HOST}/v2/email/tenants/get`;
const ASSOCIATE = `POST ${HOST}/v2/email/tenants/resources`;
const TENANT_ARN = `arn:aws:ses:us-east-1:123456789012:tenant/bc-${ACCOUNT}/tn-0123456789abcdef`;
const mail: OutgoingMail = {
  to: 'reader@example.test',
  subject: 'Hi',
  html: '<p>Hi</p>',
  text: 'Hi',
  account: ACCOUNT,
};
const created = { status: 200, body: { TenantName: `bc-${ACCOUNT}`, TenantArn: TENANT_ARN } };
const exists = {
  status: 400,
  headers: { 'x-amzn-errortype': 'AlreadyExistsException', 'x-amzn-requestid': 'req-1' },
  body: { message: 'a tenant of that name exists, mentioning hello@example.test' },
};
const sent = { status: 200, body: { MessageId: 'ses-msg-1' } };

afterEach(() => vi.restoreAllMocks());

const body = (call: HttpRequest | undefined) => JSON.parse(String(call?.body));
const urls = (http: { calls: HttpRequest[] }) => http.calls.map((c) => `${c.method} ${c.url}`);
/** A thrown reason never holds a credential or what SES wrote. */
const failure = async (run: Promise<unknown>) => {
  const error = await run.then(
    () => undefined,
    (e: Error) => e,
  );
  expect(error).toBeInstanceOf(Error);
  const text = `${error?.message}\n${error?.stack}`;
  for (const secret of [SECRET, KEY_ID, 'mentioning', 'hello@example.test']) {
    expect(text).not.toContain(secret);
  }
  return (error as Error).message;
};

describe('the tenant name', () => {
  it('is one to one with the account and never shaped by a caller', () => {
    expect(tenantName(ACCOUNT)).toBe(`bc-${ACCOUNT}`);
    expect(tenantName(OTHER)).not.toBe(tenantName(ACCOUNT));
    expect(tenantName(ACCOUNT)).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    for (const bad of [
      '',
      'acme',
      ACCOUNT.toUpperCase(),
      `${ACCOUNT}/..`,
      `${ACCOUNT} `,
      'a@b.test',
    ]) {
      expect(() => tenantName(bad)).toThrow('Email account must be an account ID');
    }
  });
});

describe('a send for an account', () => {
  it('makes the tenant, associates what it sends from, and names it and the account on the send', async () => {
    const http = fakeHttp({ [CREATE]: created, [ASSOCIATE]: { body: {} }, [SEND]: sent });
    expect(await ses.send({ http }, mail, { ...fields, configurationSet: 'events-1' })).toBe(
      'ses-msg-1',
    );
    expect(urls(http)).toEqual([CREATE, ASSOCIATE, ASSOCIATE, SEND]);
    expect(body(http.calls[0])).toEqual({ TenantName: `bc-${ACCOUNT}` });
    expect(body(http.calls[1])).toEqual({
      TenantName: `bc-${ACCOUNT}`,
      ResourceArn: 'arn:aws:ses:us-east-1:123456789012:configuration-set/events-1',
    });
    expect(body(http.calls[2])).toEqual({
      TenantName: `bc-${ACCOUNT}`,
      ResourceArn: 'arn:aws:ses:us-east-1:123456789012:identity/example.test',
    });
    expect(body(http.calls[3])).toMatchObject({
      TenantName: `bc-${ACCOUNT}`,
      EmailTags: [{ Name: 'bc-account', Value: ACCOUNT }],
    });
    // signed and never followed, like every call here
    expect(http.calls[0]).toMatchObject({ retries: 0, redirect: 'error' });
    expect(http.calls[0]?.headers?.authorization).toContain(`Credential=${KEY_ID}/`);
  });

  it('names no tenant and no tag for a mail with no account', async () => {
    const http = fakeHttp({ [SEND]: sent });
    await ses.send({ http }, { ...mail, account: undefined as never }, fields);
    expect(urls(http)).toEqual([SEND]);
    expect(body(http.calls[0])).not.toHaveProperty('TenantName');
    expect(body(http.calls[0])).not.toHaveProperty('EmailTags');
  });

  it('remembers the tenant as made, so the next sends do not repeat the calls, for ten minutes', async () => {
    const http = fakeHttp({ [CREATE]: created, [ASSOCIATE]: { body: {} }, [SEND]: sent });
    const app = { http };
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await ses.send(app, mail, fields);
    await ses.send(app, mail, fields);
    expect(urls(http).filter((u) => u === CREATE)).toHaveLength(1);
    // another account has its own tenant
    await ses.send(app, { ...mail, account: OTHER }, fields);
    expect(urls(http).filter((u) => u === CREATE)).toHaveLength(2);
    now.mockReturnValue(1_000_000 + TENANT_CACHE_MS);
    await ses.send(app, mail, fields);
    expect(urls(http).filter((u) => u === CREATE)).toHaveLength(3);
  });

  it('shares one attempt between sends at the same time', async () => {
    const http = fakeHttp({ [CREATE]: created, [ASSOCIATE]: { body: {} }, [SEND]: sent });
    const app = { http };
    await Promise.all([ses.send(app, mail, fields), ses.send(app, mail, fields)]);
    expect(urls(http).filter((u) => u === CREATE)).toHaveLength(1);
  });

  it('reads an existing tenant as success: it asks for its ARN and sends', async () => {
    const http = fakeHttp({
      [CREATE]: exists,
      [GET]: { body: { Tenant: { TenantArn: TENANT_ARN } } },
      [ASSOCIATE]: exists,
      [SEND]: sent,
    });
    expect(await ses.send({ http }, mail, fields)).toBe('ses-msg-1');
    expect(urls(http)).toEqual([CREATE, GET, ASSOCIATE, SEND]);
  });

  it.each([
    [429, 'throttling', 'limiting how fast'],
    [403, 'AccessDeniedException', 'did not accept the access key'],
    [500, 'InternalFailure', 'could not send'],
    [400, 'LimitExceededException', 'limit on tenants or identities'],
  ])('refuses a mail when the create answers %i, and sends nothing', async (status, type, said) => {
    const http = fakeHttp({
      [CREATE]: {
        status,
        headers: { 'x-amzn-errortype': type, 'x-amzn-requestid': 'req-9' },
        body: { message: 'for hello@example.test with mentioning' },
      },
      [SEND]: sent,
    });
    const message = await failure(ses.send({ http }, mail, fields));
    expect(message).toContain('sending tenant for this account could not be set up');
    expect(message).toContain('the email was not sent');
    expect(message).toContain(said);
    expect(message).toContain(`status ${status}, request req-9`);
    expect(urls(http)).toEqual([CREATE]);
  });

  it('does not remember a failure: the next send tries again', async () => {
    let answer: { status: number; body?: unknown } = { status: 503 };
    const http = fakeHttp({
      [CREATE]: () => answer,
      [ASSOCIATE]: { body: {} },
      [SEND]: sent,
    });
    const app = { http };
    await failure(ses.send(app, mail, fields));
    answer = created;
    expect(await ses.send(app, mail, fields)).toBe('ses-msg-1');
  });

  it('refuses a mail when the service configuration set or from domain cannot be associated', async () => {
    const http = fakeHttp({
      [CREATE]: created,
      [ASSOCIATE]: { status: 404, headers: { 'x-amzn-errortype': 'NotFoundException' }, body: {} },
      [SEND]: sent,
    });
    const message = await failure(ses.send({ http }, mail, fields));
    expect(message).toContain('from domain (it must be a verified domain identity');
    expect(message).toContain('the email was not sent');
    expect(urls(http)).toEqual([CREATE, ASSOCIATE]);
  });

  it("names the from domain when the service's from is on a subdomain nobody verified: the Owner verifies exactly that domain", async () => {
    const http = fakeHttp({
      [CREATE]: created,
      [ASSOCIATE]: { status: 404, headers: { 'x-amzn-errortype': 'NotFoundException' }, body: {} },
      [SEND]: sent,
    });
    const message = await failure(
      ses.send({ http }, mail, { ...fields, from: 'Test <hello@mail.example.test>' }),
    );
    expect(message).toContain(
      'from domain (it must be a verified domain identity, not only an address)',
    );
    expect(body(http.calls[1]).ResourceArn).toBe(
      'arn:aws:ses:us-east-1:123456789012:identity/mail.example.test',
    );
    expect(urls(http)).not.toContain(SEND);
  });

  it('is refused by SES, as the unverified-sender sentence, when the from is only an address identity there', async () => {
    const http = fakeHttp({
      [CREATE]: created,
      [ASSOCIATE]: { body: {} },
      [SEND]: {
        status: 400,
        headers: { 'x-amzn-errortype': 'MessageRejected' },
        body: {
          message:
            'Email address is not verified. The following identities failed the check: hello@example.test',
        },
      },
    });
    const message = await failure(ses.send({ http }, mail, fields));
    expect(message).toContain("The sender's address or domain is not verified at Amazon SES");
    expect(body(http.calls.at(-1)).TenantName).toBe(`bc-${ACCOUNT}`);
  });

  it.each([
    ['a tenant in another region', `arn:aws:ses:eu-west-1:123456789012:tenant/bc-${ACCOUNT}/t1`],
    ['an ARN of another service', `arn:aws:sns:us-east-1:123456789012:tenant/bc-${ACCOUNT}/t1`],
    ['an ARN with a path out of it', `arn:aws:ses:us-east-1:123456789012:tenant/../x`],
    ['not an ARN', 'https://evil.test/'],
  ])('refuses %s in the answer: no association is built from it', async (_name, arn) => {
    const http = fakeHttp({ [CREATE]: { body: { TenantArn: arn } }, [SEND]: sent });
    expect(await failure(ses.send({ http }, mail, fields))).toContain(
      'a tenant this code does not recognise',
    );
    expect(urls(http)).toEqual([CREATE]);
  });

  it('forgets a tenant SES no longer has: that send is refused, the next one makes it again', async () => {
    let gone = false;
    const http = fakeHttp({
      [CREATE]: created,
      [ASSOCIATE]: { body: {} },
      [SEND]: () =>
        gone
          ? { status: 404, headers: { 'x-amzn-errortype': 'NotFoundException' }, body: {} }
          : sent,
    });
    const app = { http };
    await ses.send(app, mail, fields);
    gone = true;
    await failure(ses.send(app, mail, fields));
    gone = false;
    expect(await ses.send(app, mail, fields)).toBe('ses-msg-1');
    expect(urls(http).filter((u) => u === CREATE)).toHaveLength(2);
    // that refused send was not repeated
    expect(urls(http).filter((u) => u === SEND)).toHaveLength(3);
  });

  it('refuses a send whose account is not an account ID, even if it got past sendMail', async () => {
    const http = fakeHttp({ [CREATE]: created, [SEND]: sent });
    await failure(ses.send({ http }, { ...mail, account: 'acme/../x' }, fields));
    expect(http.calls).toEqual([]);
  });

  it('signs the tenant calls with the keys given: a rotated pair is never mixed', async () => {
    const http = fakeHttp({ [CREATE]: created, [ASSOCIATE]: { body: {} }, [SEND]: sent });
    await ses.send({ http }, mail, { ...fields, accessKeyId: 'ROTATEDKEYID012345678' });
    for (const call of http.calls) {
      expect(call.headers?.authorization).toContain('Credential=ROTATEDKEYID012345678/');
      expect(JSON.stringify(call)).not.toContain(SECRET);
    }
  });
});
