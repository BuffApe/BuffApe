import { fakeHttp, type HttpRequest, type OutgoingMail } from '@buffcore/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DOMAINS_CACHE_MS, SES_REGION, ses, sesService, verifiedDomains } from './ses.ts';
import { sesFromHeader } from './ses-from.ts';
import { signV4 } from './ses-sigv4.ts';

/** Made-up credentials: no AWS account issued them. */
const SECRET = 'made-up-secret-0123456789/abcdefghijklmnopqrstu';
const KEY_ID = 'MADEUPKEYID0123456789';
const fields = {
  region: 'us-east-1',
  accessKeyId: KEY_ID,
  secretAccessKey: SECRET,
  from: 'Test <hello@example.test>',
};
const HOST = 'https://email.us-east-1.amazonaws.com';
const SEND = `POST ${HOST}/v2/email/outbound-emails`;
const LIST = `GET ${HOST}/v2/email/identities?PageSize=1000`;
const mail: OutgoingMail = {
  to: 'reader@example.test',
  subject: 'Hi',
  html: '<p>Hi</p>',
  text: 'Hi',
};
const sent = { status: 200, body: { MessageId: 'ses-msg-1' } };
const identity = (name: string, over: Record<string, unknown> = {}) => ({
  IdentityType: 'DOMAIN',
  IdentityName: name,
  VerificationStatus: 'SUCCESS',
  SendingEnabled: true,
  ...over,
});
const identities = (...list: unknown[]) => ({ status: 200, body: { EmailIdentities: list } });

afterEach(() => vi.restoreAllMocks());

/** What a thrown error, a log or a row may show: never a credential. */
const clean = (text: string) => {
  expect(text).not.toContain(SECRET);
  expect(text).not.toContain(KEY_ID);
};
const failure = async (run: Promise<unknown>) => {
  const error = await run.then(
    () => undefined,
    (e: Error) => e,
  );
  expect(error).toBeInstanceOf(Error);
  clean(`${error?.message}\n${error?.stack}`);
  return (error as Error).message;
};
const body = (call: HttpRequest | undefined) => JSON.parse(String(call?.body));

describe('SES send', () => {
  it('posts one signed v2 request and returns the message ID', async () => {
    const http = fakeHttp({ [SEND]: sent });
    const full = {
      ...mail,
      replyTo: 'replies@example.test',
      inReplyTo: '<parent@example.test>',
      references: ['<first@example.test>', '<parent@example.test>'] as const,
    };
    expect(await ses.send({ http }, full, { ...fields, configurationSet: 'config-1' })).toBe(
      'ses-msg-1',
    );
    const [call] = http.calls;
    expect(body(call)).toEqual({
      FromEmailAddress: fields.from,
      Destination: { ToAddresses: [mail.to] },
      ReplyToAddresses: ['replies@example.test'],
      Content: {
        Simple: {
          Subject: { Data: 'Hi', Charset: 'UTF-8' },
          Body: {
            Html: { Data: '<p>Hi</p>', Charset: 'UTF-8' },
            Text: { Data: 'Hi', Charset: 'UTF-8' },
          },
          Headers: [
            { Name: 'In-Reply-To', Value: '<parent@example.test>' },
            { Name: 'References', Value: '<first@example.test> <parent@example.test>' },
          ],
        },
      },
      ConfigurationSetName: 'config-1',
    });
    // never retried, never redirected, answer bounded
    expect(call).toMatchObject({ method: 'POST', retries: 0, redirect: 'error', maxBytes: 65_536 });
  });

  const url = 'https://example.test/unsubscribe?token=a%2Fb&source=mail';
  const link = { Name: 'List-Unsubscribe', Value: `<${url}>` };

  it.each([
    [{}, {}],
    [{ listUnsubscribe: { url } }, { Headers: [link] }],
    [{ listUnsubscribe: { url, oneClick: false } }, { Headers: [link] }],
    [
      { listUnsubscribe: { url, oneClick: true } },
      { Headers: [link, { Name: 'List-Unsubscribe-Post', Value: 'List-Unsubscribe=One-Click' }] },
    ],
  ])('sends only the requested unsubscribe headers: %j', async (message, expected) => {
    const http = fakeHttp({ [SEND]: sent });
    await ses.send({ http }, { ...mail, ...message }, fields);
    expect(body(http.calls[0])).toEqual({
      FromEmailAddress: fields.from,
      Destination: { ToAddresses: [mail.to] },
      Content: {
        Simple: {
          Subject: { Data: 'Hi', Charset: 'UTF-8' },
          Body: {
            Html: { Data: '<p>Hi</p>', Charset: 'UTF-8' },
            Text: { Data: 'Hi', Charset: 'UTF-8' },
          },
          ...expected,
        },
      },
    });
  });

  it('signs with SigV4 from the clock: the signature verifies and the secret is not sent', async () => {
    vi.useFakeTimers({ now: new Date('2026-03-04T05:06:07Z'), toFake: ['Date'] });
    const http = fakeHttp({ [SEND]: sent });
    await ses.send({ http }, mail, fields);
    vi.useRealTimers();
    const call = http.calls[0] as HttpRequest;
    const headers = call.headers ?? {};
    expect(headers['x-amz-date']).toBe('20260304T050607Z');
    expect(headers.authorization).toMatch(
      new RegExp(
        `^AWS4-HMAC-SHA256 Credential=${KEY_ID}/20260304/us-east-1/ses/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=[0-9a-f]{64}$`,
      ),
    );
    const again = signV4({
      method: 'POST',
      url: call.url,
      headers: { 'content-type': 'application/json' },
      body: String(call.body),
      region: 'us-east-1',
      service: 'ses',
      accessKeyId: KEY_ID,
      secretAccessKey: SECRET,
      now: new Date('2026-03-04T05:06:07Z'),
    });
    expect(headers.authorization).toBe(again.authorization);
    expect(JSON.stringify(call)).not.toContain(SECRET);
  });

  it('signs each send with the keys given for it: a rotated pair is never mixed with the old', async () => {
    const http = fakeHttp({ [SEND]: sent });
    const rotated = {
      ...fields,
      accessKeyId: 'ROTATEDKEYID012345678',
      secretAccessKey: 'new-made-up-secret-9876543210',
    };
    await ses.send({ http }, mail, fields);
    await ses.send({ http }, mail, rotated);
    const [first, second] = http.calls as HttpRequest[];
    expect(first?.headers?.authorization).toContain(`Credential=${KEY_ID}/`);
    expect(second?.headers?.authorization).toContain('Credential=ROTATEDKEYID012345678/');
    expect(JSON.stringify(http.calls)).not.toContain(rotated.secretAccessKey);
    // the second signature is the one the new secret makes, not the old
    const again = signV4({
      method: 'POST',
      url: String(second?.url),
      headers: { 'content-type': 'application/json' },
      body: String(second?.body),
      region: 'us-east-1',
      service: 'ses',
      accessKeyId: rotated.accessKeyId,
      secretAccessKey: rotated.secretAccessKey,
      now: new Date(
        String(second?.headers?.['x-amz-date']).replace(
          /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/,
          '$1-$2-$3T$4:$5:$6Z',
        ),
      ),
    });
    expect(second?.headers?.authorization).toBe(again.authorization);
  });

  it('shows the display name as one quoted name before the service address', async () => {
    const http = fakeHttp({ [SEND]: sent });
    await ses.send({ http }, { ...mail, fromName: 'x" <evil@x.com>, "y' }, fields);
    expect(body(http.calls[0]).FromEmailAddress).toBe(
      '"x\\" <evil@x.com>, \\"y" <hello@example.test>',
    );
  });

  it('refuses a region that is not an AWS region name before any call', async () => {
    for (const region of [
      '',
      'us-east-1.evil.test/',
      'US-EAST-1',
      'us-east',
      'a@b-1',
      'us-east-1\n',
    ]) {
      const http = fakeHttp({});
      expect(await failure(ses.send({ http }, mail, { ...fields, region }))).toMatch(/region/);
      expect(http.calls).toEqual([]);
    }
    expect(SES_REGION.test('eu-central-1')).toBe(true);
    expect(SES_REGION.test('us-gov-west-1')).toBe(true);
  });

  it('answers without a message ID as a plain failure', async () => {
    for (const answer of [
      { status: 200, body: {} },
      { status: 200, body: 'not json' },
    ]) {
      const http = fakeHttp({ [SEND]: answer });
      expect(await failure(ses.send({ http }, mail, fields))).toBe(
        'Amazon SES answered without a message ID',
      );
    }
  });
});

describe('SES From header', () => {
  const decoded = (text: string) =>
    [...text.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)].map((m) =>
      Buffer.from(m[1] ?? '', 'base64').toString(),
    );

  it('sends a non-ASCII display name as an encoded-word, and a plain one quoted', async () => {
    const http = fakeHttp({ [SEND]: sent });
    await ses.send({ http }, { ...mail, fromName: 'Clínica Peña' }, fields);
    expect(body(http.calls[0]).FromEmailAddress).toBe(
      '=?UTF-8?B?Q2zDrW5pY2EgUGXDsWE=?= <hello@example.test>',
    );
    expect(sesFromHeader('hello@example.test', 'Acme "Co"')).toBe(
      '"Acme \\"Co\\"" <hello@example.test>',
    );
  });

  it('splits a long name into encoded-words of at most 75 characters, never mid-character', () => {
    const name = 'Ñandú Clínica Dental Peña y Compañía de Atención Médica Ñ';
    const header = sesFromHeader('hello@example.test', name);
    const words = header.replace(/ <hello@example\.test>$/, '').split(' ');
    expect(words.length).toBeGreaterThan(1);
    for (const word of words) expect(word.length).toBeLessThanOrEqual(75);
    expect(decoded(header).join('')).toBe(name);
  });

  it("encodes the service's own non-ASCII name too, and leaves an ASCII one as it is", () => {
    expect(decoded(sesFromHeader('Clínica <hello@example.test>'))).toEqual(['Clínica']);
    expect(sesFromHeader('Test <hello@example.test>')).toBe('Test <hello@example.test>');
  });
});

describe('SES errors', () => {
  const answer = (status: number, type: string, message: string, id = 'req-123') => ({
    status,
    body: { message },
    headers: { 'x-amzn-errortype': type, 'x-amzn-requestid': id },
  });
  it.each([
    [429, 'TooManyRequestsException', 'limiting how fast'],
    [400, 'SendingPausedException', 'has paused'],
    [400, 'MessageRejected', 'sender'],
    [400, 'MailFromDomainNotVerifiedException', 'sender'],
    [403, 'SignatureDoesNotMatch', 'access key'],
    [403, 'RequestTimeTooSkewed', 'clock'],
    [403, 'UnrecognizedClientException', 'access key'],
    [400, 'BadRequestException', 'did not accept the request'],
    [500, 'InternalFailure', 'could not send'],
  ])(
    'maps %i %s to its sentence with the request ID, and nothing AWS wrote',
    async (status, type, said) => {
      const text = `${KEY_ID} ${SECRET} not verified Authorization`;
      const http = fakeHttp({ [SEND]: answer(status, `${type}:http://x/`, text) });
      const message = await failure(ses.send({ http }, mail, fields));
      expect(message).toContain(said);
      expect(message).toContain(`(status ${status}, request req-123)`);
      expect(message).not.toContain('reader@example.test');
      expect(message).not.toContain('Authorization');
      expect(http.calls).toHaveLength(1); // no retry, not even on a clock error
    },
  );

  it('says the sandbox or an unverified recipient when SES names the recipient, not the sender', async () => {
    const text =
      'Email address is not verified. The following identities failed the check in region US-EAST-1: Reader@Example.test';
    const http = fakeHttp({ [SEND]: answer(400, 'MessageRejected', text) });
    const message = await failure(ses.send({ http }, mail, fields));
    expect(message).toMatch(/^The recipient is not verified at Amazon SES: .*sandbox/);
    expect(message).not.toContain('reader@example.test');
    // the same answer naming another identity is the sender's
    const other = fakeHttp({
      [SEND]: answer(400, 'MessageRejected', text.replace('Reader', 'hello')),
    });
    expect(await failure(ses.send({ http: other }, mail, fields))).toMatch(/^The sender's address/);
    // an address that only ends with the recipient's is another identity (the sender's)
    const longer = fakeHttp({
      [SEND]: answer(
        400,
        'MessageRejected',
        text.replace('Reader@Example.test', 'areader@example.test'),
      ),
    });
    expect(await failure(ses.send({ http: longer }, mail, fields))).toMatch(
      /^The sender's address/,
    );
  });

  it('keeps an odd request ID out of the sentence', async () => {
    const http = fakeHttp({ [SEND]: answer(400, 'X', 'm', 'a b/c') });
    expect(await failure(ses.send({ http }, mail, fields))).toBe(
      'Amazon SES did not accept the request as written (status 400)',
    );
  });

  it.each([
    ['a network failure', () => Promise.reject(new Error(`boom ${SECRET} ${KEY_ID}`))],
    [
      'a redirect or an over-large answer',
      () => Promise.reject(new Error('HTTP redirect refused')),
    ],
  ])('says SES could not be reached on %s, without the cause', async (_name, request) => {
    const message = await failure(ses.send({ http: { request } }, mail, fields));
    expect(message).toMatch(/^Amazon SES could not be reached/);
  });
});

describe('SES per-mail from', () => {
  const from = 'billing@verified.test';
  const routes = (list: unknown = identities(identity('verified.test'))) =>
    ({ [LIST]: list, [SEND]: sent }) as Parameters<typeof fakeHttp>[0];
  const refused = /on a domain verified at the service/;

  it('is the service address without any read, even in another case', async () => {
    const http = fakeHttp({ [SEND]: sent });
    await ses.send({ http }, { ...mail, from: 'HELLO@example.test' }, fields);
    expect(http.calls).toHaveLength(1);
    expect(body(http.calls[0]).FromEmailAddress).toBe(fields.from);
  });

  it('is sent on a verified domain, with the name only from fromName', async () => {
    const http = fakeHttp(routes());
    const app = { http };
    await ses.send(app, { ...mail, from }, fields);
    expect(body(http.calls[1]).FromEmailAddress).toBe(from);
    await ses.send(app, { ...mail, from: 'Ann@Verified.TEST', fromName: 'Acme' }, fields);
    expect(body(http.calls[2]).FromEmailAddress).toBe('"Acme" <Ann@Verified.TEST>');
  });

  it('is refused before any send on another domain, a subdomain or a half-verified one', async () => {
    const list = identities(
      identity('verified.test'),
      identity('pending.test', { VerificationStatus: 'PENDING' }),
      identity('off.test', { SendingEnabled: false }),
      identity('one@person.test', { IdentityType: 'EMAIL_ADDRESS' }),
      identity('managed.test', { IdentityType: 'MANAGED_DOMAIN' }),
    );
    for (const bad of [
      'x@other.test',
      'x@sub.verified.test',
      'x@pending.test',
      'x@off.test',
      'one@person.test',
      'x@managed.test',
    ]) {
      const http = fakeHttp(routes(list));
      const message = await failure(ses.send({ http }, { ...mail, from: bad }, fields));
      expect(message).toMatch(refused);
      expect(message).not.toContain(bad);
      expect(http.calls.map((c) => c.method)).toEqual(['GET']);
    }
  });

  it('allows any address on the default from domain without reading the list', async () => {
    const http = fakeHttp(routes(identities()));
    await ses.send({ http }, { ...mail, from: 'Other@Example.TEST' }, fields);
    expect(http.calls.map((c) => c.method)).toEqual(['POST']);
    expect(body(http.calls[0]).FromEmailAddress).toBe('Other@Example.TEST');
  });

  it('shares one read among sends at the same time, and a failed read is not kept', async () => {
    const http = fakeHttp(routes());
    const app = { http };
    const sends = await Promise.all([1, 2, 3].map(() => ses.send(app, { ...mail, from }, fields)));
    expect(sends).toHaveLength(3);
    expect(http.calls.filter((c) => c.method === 'GET')).toHaveLength(1);
    const bad = fakeHttp({ [LIST]: { status: 500, body: {} } });
    const again = { ...fields, region: 'eu-west-1' };
    const badApp = { http: bad };
    const reads = await Promise.allSettled([
      verifiedDomains(badApp, again),
      verifiedDomains(badApp, again),
    ]);
    expect(bad.calls).toHaveLength(1);
    await verifiedDomains(badApp, again).catch(() => undefined);
    expect(reads.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(bad.calls).toHaveLength(2); // the failure was not kept
  });

  it.each([
    ['a server error', { status: 500, body: {} }, 'could not send the email (status 500)'],
    [
      'throttling',
      { status: 429, body: {}, headers: { 'x-amzn-errortype': 'TooManyRequestsException' } },
      'limiting how fast',
    ],
    ['bad credentials', { status: 403, body: {} }, 'access key'],
    ['not JSON', { status: 200, body: 'nope' }, 'not JSON'],
  ])('is refused, not guessed, when the list cannot be read (%s)', async (_name, answer, why) => {
    const http = fakeHttp(routes(answer));
    const message = await failure(ses.send({ http }, { ...mail, from }, fields));
    expect(message).toMatch(/verified domains at Amazon SES could not be read.*: /);
    expect(message).toContain(why);
    expect(http.calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('is refused when the list read fails in transit', async () => {
    const request = vi.fn().mockRejectedValue(new Error(SECRET));
    expect(await failure(ses.send({ http: { request } }, { ...mail, from }, fields))).toMatch(
      /could not be read.*could not be reached/,
    );
  });

  it('follows the pages and reads the list bounded and unredirected', async () => {
    const http = fakeHttp({
      [LIST]: { status: 200, body: { EmailIdentities: [identity('a.test')], NextToken: 'tok/+=' } },
      [`GET ${HOST}/v2/email/identities?NextToken=tok%2F%2B%3D&PageSize=1000`]: identities(
        identity('b.test'),
      ),
    });
    expect([...(await verifiedDomains({ http }, fields))].sort()).toEqual(['a.test', 'b.test']);
    // one try each: no retry of a read either
    expect(http.calls[0]).toMatchObject({
      redirect: 'error',
      maxBytes: 1_048_576,
      method: 'GET',
      retries: 0,
    });
    expect(http.calls[1]?.headers?.authorization).toMatch(/Signature=[0-9a-f]{64}$/);
  });

  it('stops at five pages and treats the rest as not verified', async () => {
    const http = fakeHttp({
      [LIST]: { status: 200, body: { EmailIdentities: [], NextToken: 't' } },
      [`GET ${HOST}/v2/email/identities?NextToken=t&PageSize=1000`]: {
        status: 200,
        body: { EmailIdentities: [identity('p.test')], NextToken: 't' },
      },
    });
    expect([...(await verifiedDomains({ http }, fields))]).toEqual(['p.test']);
    expect(http.calls).toHaveLength(5);
  });

  it('keeps the list for a minute per app, region and key, and does not keep a failure', async () => {
    const http = fakeHttp(routes());
    const app = { http };
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1_000_000);
    await ses.send(app, { ...mail, from }, fields);
    await ses.send(app, { ...mail, from }, fields);
    expect(http.calls.filter((c) => c.method === 'GET')).toHaveLength(1);
    await ses.send(app, { ...mail, from }, { ...fields, accessKeyId: 'OTHERKEYID01234567890' });
    expect(http.calls.filter((c) => c.method === 'GET')).toHaveLength(2);
    now.mockReturnValue(1_000_000 + DOMAINS_CACHE_MS);
    await ses.send(app, { ...mail, from }, fields);
    expect(http.calls.filter((c) => c.method === 'GET')).toHaveLength(3);
    const failing = fakeHttp({ [LIST]: { status: 500, body: {} } });
    await verifiedDomains({ http: failing }, fields).catch(() => undefined);
    await verifiedDomains({ http: failing }, fields).catch(() => undefined);
    expect(failing.calls.filter((c) => c.method === 'GET').length).toBeGreaterThanOrEqual(2);
  });
});

describe('SES service fields', () => {
  const reason = (over: Record<string, string>) =>
    sesService.refuse?.({ ...fields, ...over }, { APE_ENV: 'production' });

  it('accepts good fields and names the field that is wrong, never its value', () => {
    expect(reason({})).toBeUndefined();
    expect(reason({ configurationSet: 'set_1-a' })).toBeUndefined();
    expect(reason({ from: 'hello@example.test' })).toBeUndefined();
    expect(reason({ region: 'nope' })).toBe('notifications.ses.refused.region');
    expect(reason({ region: 'us-east-1/../x' })).toBe('notifications.ses.refused.region');
    expect(reason({ accessKeyId: 'short' })).toBe('notifications.ses.refused.accessKeyId');
    expect(reason({ accessKeyId: `${KEY_ID}\n` })).toBe('notifications.ses.refused.accessKeyId');
    expect(reason({ configurationSet: 'a b' })).toBe('notifications.ses.refused.configurationSet');
    expect(reason({ from: 'not an address' })).toBe('notifications.ses.refused.from');
    expect(reason({ from: 'Clínica Peña <hello@example.test>' })).toBeUndefined();
    // a quoted name is how a comma is written; the same name unquoted is refused
    expect(reason({ from: '"Acme, Inc." <hello@example.test>' })).toBeUndefined();
    expect(reason({ from: 'Acme, Inc. <hello@example.test>' })).toBe(
      'notifications.ses.refused.from',
    );
    // no control character between the name and its bracket, quoted or not
    for (const gap of ['\r\n', '\t', '\n ']) {
      for (const name of ['Acme', '"Acme"']) {
        expect(reason({ from: `${name}${gap}<hello@example.test>` })).toBe(
          'notifications.ses.refused.from',
        );
      }
    }
    for (const name of ['Evil"\r\nBcc: x@y.z', 'a\nb', 'a\0b', 'a"b', 'a<b']) {
      expect(reason({ from: `${name} <hello@example.test>` })).toBe(
        'notifications.ses.refused.from',
      );
    }
  });

  it('takes an optional SNS topic ARN of the right shape, and names it when it is wrong', () => {
    expect(reason({ topicArn: '' })).toBeUndefined();
    expect(reason({ topicArn: 'arn:aws:sns:us-east-1:123456789012:ses-events' })).toBeUndefined();
    expect(reason({ topicArn: 'arn:aws-cn:sns:cn-north-1:123456789012:e.fifo' })).toBeUndefined();
    for (const bad of [
      'ses-events',
      'arn:aws:sns:us-east-1:123:ses-events',
      'arn:aws:sqs:us-east-1:123456789012:ses-events',
      'arn:aws:sns:us-east-1:123456789012:ses events',
      'arn:aws:sns:us-east-1:123456789012:ses-events\n',
      'arn:evil:sns:us-east-1:123456789012:ses-events',
    ]) {
      expect(reason({ topicArn: bad })).toBe('notifications.ses.refused.topicArn');
    }
    expect(sesService.fields.topicArn).toMatchObject({ optional: true });
    expect(sesService.fields.topicArn?.secret).toBeFalsy();
  });

  it('keeps the secret access key a secret field and the rest plain', () => {
    const secret = Object.entries(sesService.fields).filter(([, f]) => f.secret);
    expect(secret.map(([name]) => name)).toEqual(['secretAccessKey']);
    expect(sesService.channel).toBe('email');
  });
});
