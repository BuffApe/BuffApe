import { fakeHttp } from '@buffcore/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SnsMessage } from './sns-message.ts';
import {
  canonicalString,
  certificateUrl,
  confirmSubscription,
  SnsRefusal,
  SnsUnavailable,
  snsHost,
  subscribeUrl,
  verifySns,
} from './sns-verify.ts';
import {
  CERT_URL,
  madeUpSns,
  NOW,
  SUBSCRIBE_URL,
  sesEvent,
  signedSns,
  TOPIC,
} from './test/sns-fixture.ts';

const sns = madeUpSns();
const stranger = madeUpSns();
const expired = madeUpSns(
  new Date(NOW.getTime() - 4 * 86_400_000),
  new Date(NOW.getTime() - 86_400_000),
);
const early = madeUpSns(
  new Date(NOW.getTime() + 86_400_000),
  new Date(NOW.getTime() + 2 * 86_400_000),
);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const GET_CERT = `GET ${CERT_URL}`;
const body = sesEvent('Delivery', 'ses-msg-1');
const app = (routes: Parameters<typeof fakeHttp>[0] = { [GET_CERT]: { body: sns.pem } }) =>
  ({ http: fakeHttp(routes) }) as { http: ReturnType<typeof fakeHttp> };
const as = (m: unknown) => m as SnsMessage;
const refusal = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SnsRefusal);
  return (error as SnsRefusal).reason;
};

describe('the canonical string', () => {
  const m = as({
    Type: 'Notification',
    MessageId: 'id-1',
    TopicArn: 'topic-1',
    Message: 'hello',
    Timestamp: NOW.toISOString(),
  });

  it("is AWS's: each field's name and value on lines of their own, in alphabetical order", () => {
    expect(canonicalString(m)).toBe(
      'Message\nhello\nMessageId\nid-1\nTimestamp\n2026-11-19T10:00:00.000Z\nTopicArn\ntopic-1\nType\nNotification\n',
    );
  });

  it('holds Subject, between MessageId and Timestamp, only when the message has one', () => {
    expect(canonicalString({ ...m, Subject: 'Hi' })).toBe(
      'Message\nhello\nMessageId\nid-1\nSubject\nHi\nTimestamp\n2026-11-19T10:00:00.000Z\nTopicArn\ntopic-1\nType\nNotification\n',
    );
  });

  it('for a confirmation holds SubscribeURL and Token, and is nothing without them', () => {
    const c = {
      ...m,
      Type: 'SubscriptionConfirmation' as const,
      SubscribeURL: 'https://u',
      Token: 'tok',
    };
    expect(canonicalString(c)).toBe(
      'Message\nhello\nMessageId\nid-1\nSubscribeURL\nhttps://u\nTimestamp\n2026-11-19T10:00:00.000Z\nToken\ntok\nTopicArn\ntopic-1\nType\nSubscriptionConfirmation\n',
    );
    expect(canonicalString({ ...c, Token: undefined })).toBeUndefined();
    expect(canonicalString({ ...c, SubscribeURL: undefined })).toBeUndefined();
  });
});

describe("the certificate's address", () => {
  const ok = 'https://sns.us-east-1.amazonaws.com/SimpleNotificationService-0123abcd.pem';

  it("is accepted only on the topic's own SNS host", () => {
    expect(certificateUrl(ok, TOPIC)).toBe(ok);
    expect(snsHost(TOPIC)).toBe('sns.us-east-1.amazonaws.com');
    const china = 'arn:aws-cn:sns:cn-north-1:123456789012:events';
    expect(certificateUrl(ok.replace('us-east-1', 'cn-north-1').concat(''), china)).toBeUndefined();
    expect(
      certificateUrl(
        'https://sns.cn-north-1.amazonaws.com.cn/SimpleNotificationService-0123abcd.pem',
        china,
      ),
    ).toBeDefined();
    expect(snsHost('arn:aws-us-gov:sns:us-gov-west-1:123456789012:e')).toBe(
      'sns.us-gov-west-1.amazonaws.com',
    );
    expect(snsHost('not an arn')).toBeUndefined();
  });

  it.each([
    ['an attacker host', 'https://evil.test/SimpleNotificationService-0123abcd.pem'],
    [
      'a lookalike host',
      'https://sns.us-east-1.amazonaws.com.evil.test/SimpleNotificationService-0123abcd.pem',
    ],
    [
      'a host in the user part',
      'https://sns.us-east-1.amazonaws.com@evil.test/SimpleNotificationService-0123abcd.pem',
    ],
    ['a host in the path', 'https://evil.test/sns.us-east-1.amazonaws.com/x.pem'],
    ['a host in the path of a lookalike', 'https://evil.test/.amazonaws.com/x.pem'],
    ['a prefixed host', 'https://evil-sns.us-east-1.amazonaws.com/SimpleNotificationService-0.pem'],
    ['http', 'http://sns.us-east-1.amazonaws.com/SimpleNotificationService-0123abcd.pem'],
    ['a port', 'https://sns.us-east-1.amazonaws.com:8443/SimpleNotificationService-0123abcd.pem'],
    [
      'the default port spelled out',
      'https://sns.us-east-1.amazonaws.com:443/SimpleNotificationService-0123abcd.pem',
    ],
    [
      'a user part',
      'https://someone@sns.us-east-1.amazonaws.com/SimpleNotificationService-0123abcd.pem',
    ],
    ['a query', `${ok}?x=1`],
    ['an empty query', `${ok}?`],
    ['a fragment', `${ok}#x`],
    ['another region', ok.replace('us-east-1', 'eu-west-1')],
    ['the China host for a global topic', ok.replace('amazonaws.com', 'amazonaws.com.cn')],
    [
      'an upper-case host',
      ok.replace('sns.us-east-1.amazonaws.com', 'SNS.us-east-1.amazonaws.com'),
    ],
    ['an upper-case scheme', ok.replace('https', 'HTTPS')],
    ['a backslash', ok.replace('/SimpleNotificationService', '\\SimpleNotificationService')],
    ['a space', ok.replace('0123', '01 23')],
    ['another file name', 'https://sns.us-east-1.amazonaws.com/other.pem'],
    [
      'a path that goes up',
      'https://sns.us-east-1.amazonaws.com/a/../SimpleNotificationService-0.pem',
    ],
    ['a deeper path', 'https://sns.us-east-1.amazonaws.com/x/SimpleNotificationService-0.pem'],
    ['a file that is not .pem', ok.replace('.pem', '.txt')],
    ['a percent-encoded name', ok.replace('0123', '%30123')],
    ['a non-ASCII look-alike letter', ok.replace('sns', 'snsе')],
    ['nothing', ''],
    ['not a URL', 'sns.us-east-1.amazonaws.com'],
  ])('is refused for %s', (_name, raw) => {
    expect(certificateUrl(raw, TOPIC)).toBeUndefined();
  });
});

describe("a subscription's address", () => {
  const ok = SUBSCRIBE_URL;

  it('is accepted on the topic host with our topic and a token', () => {
    expect(subscribeUrl(ok, TOPIC)).toBeDefined();
  });

  it.each([
    ['another host', ok.replace('sns.us-east-1.amazonaws.com', 'evil.test')],
    ['a lookalike host', ok.replace('amazonaws.com/', 'amazonaws.com.evil.test/')],
    ['a user part', ok.replace('https://', 'https://sns.us-east-1.amazonaws.com@evil.test/#')],
    ['http', ok.replace('https', 'http')],
    ['a port', ok.replace('amazonaws.com/', 'amazonaws.com:8443/')],
    ['another path', ok.replace('com/?', 'com/x?')],
    ['another action', ok.replace('ConfirmSubscription', 'DeleteTopic')],
    ['another topic', ok.replace('made-up-ses-events', 'someone-elses')],
    ['no token', ok.replace('&Token=made-up-token', '')],
    ['a second topic', `${ok}&TopicArn=arn:aws:sns:us-east-1:123456789012:other`],
    ['another region', ok.replace('us-east-1.amazonaws', 'eu-west-1.amazonaws')],
    ['a backslash', ok.replace('com/?', 'com/\\?')],
    ['a space', `${ok} `],
    ['nothing', ''],
  ])('is refused for %s', (_name, raw) => {
    expect(subscribeUrl(raw, TOPIC)).toBeUndefined();
  });
});

describe('the signature', () => {
  it.each(['1', '2'] as const)('is accepted for SignatureVersion %s', async (v) => {
    await expect(verifySns(app(), signedSns(sns, { Message: body }, v), TOPIC)).resolves.toBe(
      undefined,
    );
  });

  it('holds for a subject, for non-ASCII text and for a confirmation', async () => {
    const http = app();
    for (const fields of [
      { Message: body, Subject: 'Amazon SES Email Event Notification' },
      { Message: 'ñandú ✓ \u{1F600}' },
      { Message: 'You have chosen to subscribe', Type: 'SubscriptionConfirmation' as const },
      { Message: 'bye', Type: 'UnsubscribeConfirmation' as const },
    ]) {
      await expect(verifySns(http, signedSns(sns, fields), TOPIC)).resolves.toBe(undefined);
    }
  });

  it.each([
    ['Message', 'something else'],
    ['MessageId', '11111111-2222-3333-4444-555555555555'],
    ['Subject', 'a subject added'],
    ['Timestamp', new Date(NOW.getTime() - 1_000).toISOString()],
    ['Type', 'UnsubscribeConfirmation'],
    ['SignatureVersion', '1'],
  ])('refuses a message whose %s was changed after signing', async (field, value) => {
    const signed = signedSns(sns, { Message: body });
    const forged = { ...signed, [field]: value };
    await refusal(verifySns(app(), as(forged), TOPIC));
  });

  it('refuses a confirmation whose SubscribeURL or Token was changed', async () => {
    const signed = signedSns(sns, { Message: 'm', Type: 'SubscriptionConfirmation' });
    for (const change of [{ Token: 'other' }, { SubscribeURL: `${SUBSCRIBE_URL}&x=1` }]) {
      expect(await refusal(verifySns(app(), as({ ...signed, ...change }), TOPIC))).toMatch(
        /signature|shape/,
      );
    }
  });

  it("refuses another key's signature, an empty one and a truncated one", async () => {
    const wrongKey = signedSns(stranger, { Message: body });
    expect(await refusal(verifySns(app(), wrongKey, TOPIC))).toBe('signature');
    const signed = signedSns(sns, { Message: body });
    expect(await refusal(verifySns(app(), { ...signed, Signature: 'AAAA' }, TOPIC))).toBe(
      'signature',
    );
    expect(
      await refusal(verifySns(app(), { ...signed, Signature: signed.Signature.slice(8) }, TOPIC)),
    ).toBe('signature');
  });

  it('refuses a message signed under one version but claiming the other', async () => {
    const signed = signedSns(sns, { Message: body }, '1');
    expect(await refusal(verifySns(app(), { ...signed, SignatureVersion: '2' }, TOPIC))).toBe(
      'signature',
    );
  });

  it('refuses a message that names an attacker certificate, never fetching it', async () => {
    const http = app();
    for (const url of [
      'https://evil.test/SimpleNotificationService-0.pem',
      'https://sns.us-east-1.amazonaws.com.evil.test/SimpleNotificationService-0.pem',
      CERT_URL.replace('https', 'http'),
    ]) {
      // signed by a key the attacker holds, certificate served at the attacker's address
      const forged = signedSns(stranger, { Message: body, SigningCertURL: url });
      expect(await refusal(verifySns(http, forged, TOPIC))).toBe('shape');
    }
    expect(http.http.calls).toHaveLength(0);
  });

  it("refuses another topic's message, even one genuinely signed, before any fetch", async () => {
    const http = app();
    const other = signedSns(sns, {
      Message: body,
      TopicArn: 'arn:aws:sns:us-east-1:123456789012:someone-elses',
    });
    expect(await refusal(verifySns(http, other, TOPIC))).toBe('topic');
    expect(await refusal(verifySns(http, signedSns(sns, { Message: body }), 'not an arn'))).toBe(
      'topic',
    );
    expect(http.http.calls).toHaveLength(0);
  });

  it('refuses a message older than an hour, or more than five minutes ahead, before any fetch', async () => {
    const http = app();
    const at = (ms: number) => new Date(Date.now() + ms).toISOString();
    await verifySns(http, signedSns(sns, { Message: body, Timestamp: at(-59 * 60_000) }), TOPIC);
    await verifySns(http, signedSns(sns, { Message: body, Timestamp: at(4 * 60_000) }), TOPIC);
    const fresh = app();
    for (const ms of [-61 * 60_000, -24 * 3_600_000, 6 * 60_000, 86_400_000]) {
      const old = signedSns(sns, { Message: body, Timestamp: at(ms) });
      expect(await refusal(verifySns(fresh, old, TOPIC))).toBe('old');
    }
    expect(
      await refusal(
        verifySns(fresh, { ...signedSns(sns, { Message: body }), Timestamp: 'x' }, TOPIC),
      ),
    ).toBe('old');
    expect(fresh.http.calls).toHaveLength(0);
  });

  it('refuses a confirmation whose SubscribeURL is not ours, before any fetch', async () => {
    const http = app();
    const forged = signedSns(sns, {
      Message: 'm',
      Type: 'SubscriptionConfirmation',
      SubscribeURL: 'https://evil.test/?Action=ConfirmSubscription',
    });
    expect(await refusal(verifySns(http, forged, TOPIC))).toBe('shape');
    expect(http.http.calls).toHaveLength(0);
  });
});

describe('the certificate', () => {
  const valid = () => signedSns(sns, { Message: body });

  it('is fetched with no redirect, a size cap, a timeout and no retry', async () => {
    const http = app();
    await verifySns(http, valid(), TOPIC);
    expect(http.http.calls).toHaveLength(1);
    expect(http.http.calls[0]).toMatchObject({
      method: 'GET',
      url: CERT_URL,
      redirect: 'error',
      maxBytes: 16 * 1024,
      timeoutMs: 5_000,
      retries: 0,
    });
  });

  it('is never accepted unverified when it cannot be fetched', async () => {
    for (const routes of [
      { [GET_CERT]: { status: 404, body: 'no' } },
      { [GET_CERT]: { status: 302, body: '', headers: { location: 'https://evil.test/' } } },
      {},
    ]) {
      const error = await verifySns(app(routes as never), valid(), TOPIC).catch((e) => e);
      expect(error).toBeInstanceOf(SnsUnavailable);
    }
  });

  it('refuses text that is not a certificate, an expired one and one not yet valid', async () => {
    for (const pem of [
      'not a certificate',
      '',
      '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----',
    ]) {
      expect(await refusal(verifySns(app({ [GET_CERT]: { body: pem } }), valid(), TOPIC))).toBe(
        'certificate',
      );
    }
    for (const bad of [expired, early]) {
      const forged = signedSns(bad, { Message: body });
      expect(await refusal(verifySns(app({ [GET_CERT]: { body: bad.pem } }), forged, TOPIC))).toBe(
        'certificate',
      );
    }
  });

  it('is kept six hours, and fetched again after', async () => {
    const http = app();
    await verifySns(http, valid(), TOPIC);
    await verifySns(http, valid(), TOPIC);
    expect(http.http.calls).toHaveLength(1);
    vi.setSystemTime(Date.now() + 5 * 3_600_000);
    await verifySns(http, signedSns(sns, { Message: body }), TOPIC, Date.now());
    expect(http.http.calls).toHaveLength(1);
    vi.setSystemTime(Date.now() + 2 * 3_600_000);
    await verifySns(http, signedSns(sns, { Message: body }), TOPIC, Date.now());
    expect(http.http.calls).toHaveLength(2);
  });

  it('is not used once it has expired, even from the cache', async () => {
    const soon = madeUpSns(new Date(Date.now() - 86_400_000), new Date(Date.now() + 3_600_000));
    const http = app({ [GET_CERT]: { body: soon.pem } });
    await verifySns(http, signedSns(soon, { Message: body }), TOPIC);
    vi.setSystemTime(Date.now() + 2 * 3_600_000);
    expect(
      await refusal(verifySns(http, signedSns(soon, { Message: body }), TOPIC, Date.now())),
    ).toBe('certificate');
  });

  it('remembers a failed fetch for ten seconds, so a flood fetches once', async () => {
    const http = app({ [GET_CERT]: { status: 500, body: '' } });
    for (let i = 0; i < 5; i++) {
      await expect(verifySns(http, valid(), TOPIC)).rejects.toBeInstanceOf(SnsUnavailable);
    }
    expect(http.http.calls).toHaveLength(1);
    vi.setSystemTime(Date.now() + 9_000);
    await expect(verifySns(http, valid(), TOPIC)).rejects.toBeInstanceOf(SnsUnavailable);
    expect(http.http.calls).toHaveLength(1);
    vi.setSystemTime(Date.now() + 2_000);
    await expect(verifySns(http, valid(), TOPIC)).rejects.toBeInstanceOf(SnsUnavailable);
    expect(http.http.calls).toHaveLength(2);
  });

  it('is never pushed out by forged messages that name fresh certificate addresses', async () => {
    const http = app();
    await verifySns(http, valid(), TOPIC);
    const forgedUrl = (i: number) =>
      `https://sns.us-east-1.amazonaws.com/SimpleNotificationService-forged${i}.pem`;
    const forge = (i: number) =>
      signedSns(stranger, { Message: body, SigningCertURL: forgedUrl(i) });
    for (const round of [0, 1, 2]) {
      for (let i = 0; i < 30; i++) {
        const error = await verifySns(http, forge(round * 100 + i), TOPIC).catch((e) => e);
        expect(error).toBeInstanceOf(SnsUnavailable);
      }
      // the real certificate is still there, and is not fetched again
      await expect(verifySns(http, valid(), TOPIC)).resolves.toBe(undefined);
      expect(http.http.calls.filter((c) => c.url === CERT_URL)).toHaveLength(1);
      vi.setSystemTime(Date.now() + 61_000);
    }
  });

  it('keeps a good certificate in use past its six hours while the budget is spent, or the fetch fails', async () => {
    let healthy = true;
    const http = app({
      [GET_CERT]: () => (healthy ? { body: sns.pem } : { status: 500, body: '' }),
    });
    await verifySns(http, valid(), TOPIC);
    for (let i = 0; i < 12; i++) {
      await verifySns(
        http,
        signedSns(stranger, {
          Message: body,
          SigningCertURL: `https://sns.us-east-1.amazonaws.com/SimpleNotificationService-x${i}.pem`,
        }),
        TOPIC,
      ).catch(() => undefined);
    }
    vi.setSystemTime(Date.now() + 7 * 3_600_000);
    // refetched outside the budget
    await verifySns(http, signedSns(sns, { Message: body }), TOPIC);
    expect(http.http.calls.filter((c) => c.url === CERT_URL)).toHaveLength(2);
    // and still served when the refetch fails
    healthy = false;
    vi.setSystemTime(Date.now() + 7 * 3_600_000);
    await verifySns(http, signedSns(sns, { Message: body }), TOPIC);
    expect(http.http.calls.filter((c) => c.url === CERT_URL)).toHaveLength(3);
  });

  const forgedNaming = (url: string) => ({
    ...signedSns(sns, { Message: body }),
    Signature: 'AAAA',
    SigningCertURL: url,
  });
  const fetchesOf = (http: ReturnType<typeof app>) =>
    http.http.calls.filter((c) => c.url === CERT_URL).length;
  const outcome = (promise: Promise<unknown>) =>
    promise.then(
      () => 'ok',
      (e: unknown) =>
        e instanceof SnsUnavailable
          ? `unavailable${e.gone ? ':gone' : ''}`
          : (e as SnsRefusal).reason,
    );

  it('drops an old certificate whose address now answers 404, fetching once in ten seconds, and never serves it again', async () => {
    let status = 200;
    const http = app({
      [GET_CERT]: () => (status === 200 ? { body: sns.pem } : { status, body: '' }),
    });
    await verifySns(http, valid(), TOPIC);
    vi.setSystemTime(Date.now() + 7 * 3_600_000);
    status = 404;
    for (let i = 0; i < 50; i++) {
      expect(await outcome(verifySns(http, forgedNaming(CERT_URL), TOPIC))).toBe(
        'unavailable:gone',
      );
    }
    expect(fetchesOf(http)).toBe(2);
    // a month on, with the address still gone: not served from memory
    vi.setSystemTime(Date.now() + 30 * 86_400_000);
    expect(await outcome(verifySns(http, valid(), TOPIC))).toBe('unavailable:gone');
    // and it comes back when the address does
    status = 200;
    vi.setSystemTime(Date.now() + 11_000);
    await verifySns(http, valid(), TOPIC);
  });

  it('serves an old certificate after a 5xx or a network error for 24 hours in all, fetching once in ten seconds', async () => {
    let status = 200;
    const http = app({
      [GET_CERT]: () => (status === 200 ? { body: sns.pem } : { status, body: '' }),
    });
    await verifySns(http, valid(), TOPIC);
    vi.setSystemTime(Date.now() + 7 * 3_600_000);
    status = 503;
    for (let i = 0; i < 50; i++) {
      expect(await outcome(verifySns(http, forgedNaming(CERT_URL), TOPIC))).toBe('signature');
    }
    expect(await outcome(verifySns(http, valid(), TOPIC))).toBe('ok');
    expect(fetchesOf(http)).toBe(2);
    vi.setSystemTime(Date.now() + 18 * 3_600_000);
    expect(await outcome(verifySns(http, valid(), TOPIC))).toBe('unavailable');
    // dropped, not served again
    vi.setSystemTime(Date.now() + 11_000);
    expect(await outcome(verifySns(http, valid(), TOPIC))).toBe('unavailable');
  });

  it('keeps only certificates valid now, so older ones cannot push out the current one', async () => {
    const routes: Record<string, { body: string }> = { [GET_CERT]: { body: sns.pem } };
    const urls = Array.from(
      { length: 12 },
      (_v, i) => `https://sns.us-east-1.amazonaws.com/SimpleNotificationService-old${i}.pem`,
    );
    urls.forEach((u, i) => {
      routes[`GET ${u}`] = { body: (i % 2 ? early : expired).pem };
    });
    const http = app(routes);
    await verifySns(http, valid(), TOPIC);
    vi.setSystemTime(Date.now() + 1_000);
    for (const [i, u] of urls.entries()) {
      const old = signedSns(i % 2 ? early : expired, { Message: body, SigningCertURL: u });
      expect(await outcome(verifySns(http, old, TOPIC))).toBe('certificate');
      vi.setSystemTime(Date.now() + 7_000);
    }
    await verifySns(http, valid(), TOPIC);
    expect(fetchesOf(http)).toBe(1);
  });

  it('shares one fetch between messages that arrive together', async () => {
    const http = app();
    await Promise.all([1, 2, 3].map(() => verifySns(http, valid(), TOPIC)));
    expect(http.http.calls).toHaveLength(1);
  });

  it('is fetched at most ten new times a minute, then the message waits for SNS to send it again', async () => {
    const routes: Record<string, { body: string }> = {};
    const urls = Array.from(
      { length: 12 },
      (_v, i) => `https://sns.us-east-1.amazonaws.com/SimpleNotificationService-n${i}.pem`,
    );
    for (const url of urls) routes[`GET ${url}`] = { body: sns.pem };
    const http = app(routes);
    const results = [];
    for (const url of urls) {
      results.push(
        await verifySns(http, signedSns(sns, { Message: body, SigningCertURL: url }), TOPIC).then(
          () => 'ok',
          (e: unknown) => (e instanceof SnsUnavailable ? 'wait' : 'other'),
        ),
      );
    }
    expect(results).toEqual([...Array(10).fill('ok'), 'wait', 'wait']);
    expect(http.http.calls).toHaveLength(10);
    vi.setSystemTime(Date.now() + 61_000);
    await verifySns(http, signedSns(sns, { Message: body, SigningCertURL: urls[11] }), TOPIC);
    expect(http.http.calls).toHaveLength(11);
  });

  it('keeps no more than eight addresses', async () => {
    const urls = Array.from(
      { length: 9 },
      (_v, i) => `https://sns.us-east-1.amazonaws.com/SimpleNotificationService-m${i}.pem`,
    );
    const http = app(Object.fromEntries(urls.map((u) => [`GET ${u}`, { body: sns.pem }])));
    for (const url of urls) {
      await verifySns(http, signedSns(sns, { Message: body, SigningCertURL: url }), TOPIC);
    }
    await verifySns(http, signedSns(sns, { Message: body, SigningCertURL: urls[8] }), TOPIC);
    expect(http.http.calls).toHaveLength(9);
    vi.setSystemTime(Date.now() + 1_000);
    await verifySns(http, signedSns(sns, { Message: body, SigningCertURL: urls[0] }), TOPIC);
    expect(http.http.calls).toHaveLength(10);
  });

  it("does not use one address's certificate for another", async () => {
    const other = 'https://sns.us-east-1.amazonaws.com/SimpleNotificationService-other.pem';
    const http = app({ [GET_CERT]: { body: sns.pem }, [`GET ${other}`]: { body: stranger.pem } });
    await verifySns(http, valid(), TOPIC);
    // signed by `sns`, but naming the address that serves the stranger's certificate
    const forged = signedSns(sns, { Message: body, SigningCertURL: other });
    expect(await refusal(verifySns(http, forged, TOPIC))).toBe('signature');
  });
});

describe('following a confirmation', () => {
  const message = () => signedSns(sns, { Message: 'm', Type: 'SubscriptionConfirmation' });

  it('is one GET of that address, with no redirect, a cap and a timeout', async () => {
    const http = app({ [`GET ${SUBSCRIBE_URL}`]: { body: 'ok' } });
    await confirmSubscription(http, message(), TOPIC);
    expect(http.http.calls).toHaveLength(1);
    expect(http.http.calls[0]).toMatchObject({
      url: SUBSCRIBE_URL,
      redirect: 'error',
      maxBytes: 64 * 1024,
      retries: 0,
    });
  });

  it('is never made to another address, and a failure asks SNS to send it again', async () => {
    const http = app({ [`GET ${SUBSCRIBE_URL}`]: { status: 500, body: '' } });
    await expect(
      confirmSubscription(http, { ...message(), SubscribeURL: 'https://evil.test/?x=1' }, TOPIC),
    ).rejects.toBeInstanceOf(SnsRefusal);
    expect(http.http.calls).toHaveLength(0);
    await expect(confirmSubscription(http, message(), TOPIC)).rejects.toBeInstanceOf(
      SnsUnavailable,
    );
    await expect(confirmSubscription(app({}), message(), TOPIC)).rejects.toBeInstanceOf(
      SnsUnavailable,
    );
  });
});
