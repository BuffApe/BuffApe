import { defineProduct } from '@buffcore/config';
import { runSeeds, uuidv7 } from '@buffcore/db';
import { type Actor, defineModule, fakeHttp, type HttpRequest } from '@buffcore/server';
import { createTestApp, queuedJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { setFields, turnOff, turnOn } from '../ops/services-admin.ts';
import { Notification } from './entities.ts';
import { SES_WEBHOOK_PATH } from './ses-webhook.ts';
import {
  CERT_URL,
  madeUpSns,
  NOW,
  type SnsFields,
  SUBSCRIBE_URL,
  sesEvent,
  signedSns,
  TOPIC,
} from './test/sns-fixture.ts';

const product = defineProduct({
  name: 'test',
  buffcore: '0.5.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
});

const sns = madeUpSns();
const stranger = madeUpSns();
const owner: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
const GONE = 'https://sns.us-east-1.amazonaws.com/SimpleNotificationService-gone.pem';
const http = fakeHttp({
  [`GET ${CERT_URL}`]: { body: sns.pem },
  [`GET ${GONE}`]: { status: 500, body: '' },
  [`GET ${SUBSCRIBE_URL}`]: { body: '<ConfirmSubscriptionResponse/>' },
});
const downstream = defineModule({
  key: 'watching',
  description: 'A subscriber of the bounce event.',
  jobs: [{ name: 'watching.bounced', on: 'email_bounced', run: async () => undefined }],
});

/** Made-up credentials: no AWS account issued them. */
const FIELDS = {
  region: 'us-east-1',
  accessKeyId: 'MADEUPKEYID0123456789',
  secretAccessKey: 'made-up-secret-0123456789/abcdefghijklmnopqrstu',
  from: 'hello@example.test',
};

describe('SES events through SNS', () => {
  let t: TestApp;
  const ctx = () => t.app.ctx({ actor: owner });
  const sql = <R>(query: string) => t.app.orm.em.fork().execute<R[]>(query);
  const row = async (messageId: string) => t.app.orm.em.fork().findOne(Notification, { messageId });
  const events = () =>
    sql<{
      id: string;
      name: string;
      subject_type: string | null;
      subject_id: string | null;
      account_id: string | null;
      props: Record<string, unknown>;
    }>('select id, name, subject_type, subject_id, account_id, props from events order by name');
  const refusals = () => http.calls.filter((c: HttpRequest) => c.url.includes('amazonaws.com'));
  const lines: unknown[][] = [];

  /** A sent email row, as the send job leaves it after SES accepts the mail. */
  async function sentRow(messageId: string, status: 'sent' | 'delivered' | 'bounced' = 'sent') {
    const em = t.app.orm.em.fork();
    const id = uuidv7();
    em.create(Notification, {
      id,
      kind: 'test.hello',
      channel: 'email',
      recipientKind: 'member',
      recipientId: MINIMAL.member.id,
      accountId: MINIMAL.account.id,
      locale: 'en',
      status,
      messageId,
    });
    await em.flush();
    return id;
  }

  const post = (message: unknown, headers: Record<string, string> = {}) =>
    t.server.inject({
      method: 'POST',
      url: SES_WEBHOOK_PATH,
      headers: { 'content-type': 'text/plain; charset=UTF-8', ...headers },
      body: typeof message === 'string' ? message : JSON.stringify(message),
    });
  const note = (event: string, fields: Partial<SnsFields> = {}) =>
    signedSns(sns, { Message: event, ...fields });

  beforeAll(async () => {
    t = await createTestApp({
      modules: [...buffcoreModules(product), downstream],
      product,
      http,
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    await setFields(ctx(), 'ses', { ...FIELDS, topicArn: TOPIC });
    await turnOn(ctx(), 'ses');
    // every line the request's logger writes, whatever the test level
    const child = t.app.log.child.bind(t.app.log);
    vi.spyOn(t.app.log, 'child').mockImplementation((...args: Parameters<typeof child>) => {
      const logger = child(...args);
      for (const level of ['info', 'warn'] as const) {
        logger[level] = ((...a: unknown[]) => lines.push(a)) as never;
      }
      return logger;
    });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(async () => {
    await sql('delete from notifications');
    await sql('delete from events');
    await sql('delete from buffcore_jobs').catch(() => undefined);
    lines.length = 0;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  describe('each event kind marks its row and tells the product', () => {
    it('marks a sent row delivered and records one event about it, naming the account', async () => {
      const id = await sentRow('ses-msg-1');
      const message = note(sesEvent('Delivery', 'ses-msg-1'));
      const res = await post(message);
      expect(res.statusCode).toBe(204);
      expect((await row('ses-msg-1'))?.status).toBe('delivered');
      expect(await events()).toEqual([
        {
          id: message.MessageId,
          name: 'email_delivered',
          subject_type: 'notification',
          subject_id: id,
          account_id: MINIMAL.account.id,
          props: { account: MINIMAL.account.id },
        },
      ]);
    });

    it.each([
      ['Permanent', 'permanent'],
      ['Transient', 'transient'],
      ['Undetermined', 'undetermined'],
    ])(
      'marks a %s bounce bounced, with a fixed reason and the kind in the event',
      async (type, kind) => {
        await sentRow('ses-msg-2');
        const event = sesEvent('Bounce', 'ses-msg-2', {
          bounce: { bounceType: type, bouncedRecipients: [{ emailAddress: 'mia@example.test' }] },
        });
        expect((await post(note(event))).statusCode).toBe(204);
        expect(await row('ses-msg-2')).toMatchObject({
          status: 'bounced',
          reason: `bounce:${kind}`,
        });
        expect(await events()).toMatchObject([{ name: 'email_bounced', props: { kind } }]);
        // nothing in an event or a row names the recipient
        expect(JSON.stringify([await events(), await row('ses-msg-2')])).not.toContain(
          'mia@example',
        );
      },
    );

    it('records a complaint as an event and leaves the row as it is, delivered or not', async () => {
      await sentRow('ses-msg-3');
      await sentRow('ses-msg-3b', 'delivered');
      for (const id of ['ses-msg-3', 'ses-msg-3b']) {
        const event = sesEvent('Complaint', id, {
          complaint: { complainedRecipients: [{ emailAddress: 'mia@example.test' }] },
        });
        expect((await post(note(event))).statusCode).toBe(204);
      }
      expect(await row('ses-msg-3')).toMatchObject({ status: 'sent', reason: null });
      expect(await row('ses-msg-3b')).toMatchObject({ status: 'delivered', reason: null });
      expect(await events()).toMatchObject([
        { name: 'email_complained', props: {} },
        { name: 'email_complained', props: {} },
      ]);
    });

    it('marks every row that has the provider message ID, as Resend’s webhook does', async () => {
      await sentRow('ses-twice');
      await sentRow('ses-twice', 'delivered');
      await post(note(sesEvent('Bounce', 'ses-twice', { bounce: { bounceType: 'Permanent' } })));
      const rows = await t.app.orm.em.fork().find(Notification, { messageId: 'ses-twice' });
      expect(rows.map((r) => [r.status, r.reason])).toEqual([
        ['bounced', 'bounce:permanent'],
        ['bounced', 'bounce:permanent'],
      ]);
      expect(await events()).toHaveLength(1);
      await sentRow('ses-twice-d');
      await sentRow('ses-twice-d');
      await post(note(sesEvent('Delivery', 'ses-twice-d')));
      const both = await t.app.orm.em.fork().find(Notification, { messageId: 'ses-twice-d' });
      expect(both.map((r) => r.status)).toEqual(['delivered', 'delivered']);
    });

    it('also reads SES’s older identity notifications, which name the kind notificationType', async () => {
      await sentRow('ses-msg-4');
      const old = JSON.stringify({
        notificationType: 'Delivery',
        mail: { messageId: 'ses-msg-4' },
      });
      expect((await post(note(old))).statusCode).toBe(204);
      expect((await row('ses-msg-4'))?.status).toBe('delivered');
    });

    it('moves a delivered row to bounced, and never a bounced row back to delivered', async () => {
      await sentRow('ses-msg-5', 'delivered');
      await post(note(sesEvent('Bounce', 'ses-msg-5', { bounce: { bounceType: 'Permanent' } })));
      expect((await row('ses-msg-5'))?.status).toBe('bounced');
      await post(note(sesEvent('Delivery', 'ses-msg-5')));
      expect(await row('ses-msg-5')).toMatchObject({
        status: 'bounced',
        reason: 'bounce:permanent',
      });
    });

    it('does not move a queued or failed row', async () => {
      const em = t.app.orm.em.fork();
      for (const [messageId, status] of [
        ['ses-q', 'queued'],
        ['ses-f', 'failed'],
      ] as const) {
        em.create(Notification, {
          id: uuidv7(),
          kind: 'test.hello',
          channel: 'email',
          recipientKind: 'member',
          recipientId: MINIMAL.member.id,
          locale: 'en',
          status,
          messageId,
        });
      }
      await em.flush();
      await post(note(sesEvent('Delivery', 'ses-q')));
      await post(note(sesEvent('Complaint', 'ses-f')));
      expect((await row('ses-q'))?.status).toBe('queued');
      expect((await row('ses-f'))?.status).toBe('failed');
    });

    it('queues the product’s subscriber once per event', async () => {
      await sentRow('ses-msg-6');
      const message = note(
        sesEvent('Bounce', 'ses-msg-6', { bounce: { bounceType: 'Permanent' } }),
      );
      await post(message);
      const jobs = await queuedJobs(t.app);
      expect(jobs.map((j) => [j.name, j.key])).toEqual([['watching.bounced', message.MessageId]]);
    });

    it('is 2xx for a message that matches no row, and records no event', async () => {
      await sentRow('ses-known');
      for (const event of [
        sesEvent('Delivery', 'ses-unknown'),
        sesEvent('Bounce', 'ses-unknown', { bounce: { bounceType: 'Permanent' } }),
        sesEvent('Complaint', 'ses-unknown'),
      ]) {
        expect((await post(note(event))).statusCode).toBe(204);
      }
      expect((await row('ses-known'))?.status).toBe('sent');
      expect(await events()).toEqual([]);
    });

    describe('a mail sent with an account tag (a tenant send)', () => {
      const TAGGED = '0193a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
      const tagged = (kind: string, id: string, tags: unknown, extra: object = {}) =>
        JSON.stringify({ eventType: kind, mail: { messageId: id, tags }, ...extra });

      it('records one event naming the tag account for a mail with no row, and no subject', async () => {
        for (const [kind, extra] of [
          ['Delivery', {}],
          ['Bounce', { bounce: { bounceType: 'Permanent' } }],
          ['Complaint', {}],
        ] as const) {
          const message = note(
            tagged(kind, 'ses-direct', { 'bc-account': [TAGGED], other: ['x'] }, extra),
          );
          expect((await post(message)).statusCode).toBe(204);
        }
        expect(await events()).toEqual([
          expect.objectContaining({
            name: 'email_bounced',
            subject_type: null,
            subject_id: null,
            account_id: TAGGED,
            props: { kind: 'permanent', account: TAGGED },
          }),
          expect.objectContaining({
            name: 'email_complained',
            account_id: TAGGED,
            props: { account: TAGGED },
          }),
          expect.objectContaining({
            name: 'email_delivered',
            account_id: TAGGED,
            props: { account: TAGGED },
          }),
        ]);
      });

      it('reaches a subscriber with the account as a prop and no subject', async () => {
        const message = note(
          tagged(
            'Bounce',
            'ses-direct-2',
            { 'bc-account': [TAGGED] },
            { bounce: { bounceType: 'Transient' } },
          ),
        );
        await post(message);
        const [job] = await queuedJobs(t.app, 'watching.bounced');
        expect(job?.payload).toMatchObject({
          name: 'email_bounced',
          subject: null,
          props: { kind: 'transient', account: TAGGED },
        });
      });

      it('prefers the row account, and still marks the row', async () => {
        await sentRow('ses-both');
        await post(note(tagged('Delivery', 'ses-both', { 'bc-account': [TAGGED] })));
        expect((await row('ses-both'))?.status).toBe('delivered');
        expect(await events()).toMatchObject([{ account_id: MINIMAL.account.id }]);
      });

      it('ignores a tag that is not an account ID, or tags that do not fit, and records nothing for a mail with no row', async () => {
        for (const tags of [
          { 'bc-account': ['Acme Inc'] },
          { 'bc-account': [TAGGED.toUpperCase()] },
          { 'bc-account': [] },
          { 'bc-account': TAGGED },
          { 'bc-account': [7] },
          { account: [TAGGED] },
          ['account'],
          'account',
          null,
        ]) {
          expect((await post(note(tagged('Delivery', 'ses-odd', tags)))).statusCode).toBe(204);
        }
        expect(await events()).toEqual([]);
        // an odd tags shape never makes a good event unreadable: the row is still marked
        await sentRow('ses-odd-row');
        await post(note(tagged('Delivery', 'ses-odd-row', 'account')));
        expect((await row('ses-odd-row'))?.status).toBe('delivered');
        expect(await events()).toMatchObject([{ account_id: MINIMAL.account.id }]);
      });

      it('records the same SNS message once', async () => {
        const message = note(tagged('Delivery', 'ses-twice', { 'bc-account': [TAGGED] }));
        await post(message);
        await post(message);
        expect(await events()).toHaveLength(1);
      });
    });

    it('does not match a row of another channel', async () => {
      const em = t.app.orm.em.fork();
      em.create(Notification, {
        id: uuidv7(),
        kind: 'test.hello',
        channel: 'push',
        recipientKind: 'member',
        recipientId: MINIMAL.member.id,
        locale: 'en',
        status: 'sent',
        messageId: 'ses-push',
      });
      await em.flush();
      await post(note(sesEvent('Delivery', 'ses-push')));
      expect((await row('ses-push'))?.status).toBe('sent');
    });
  });

  describe('a paused tenant (its SES event name is not known with confidence, so it is not guessed)', () => {
    it('is verified and then ignored: acknowledged, and nothing is recorded', async () => {
      const paused = JSON.stringify({
        eventType: 'TenantPaused',
        tenant: { tenantName: MINIMAL.account.id },
      });
      expect((await post(note(paused))).statusCode).toBe(204);
      expect(await events()).toEqual([]);
      // not verified, so not even acknowledged
      const forged = signedSns(stranger, { Message: paused });
      expect((await post(forged)).statusCode).toBe(401);
    });
  });

  describe('what is not acted on', () => {
    it('acknowledges kinds it does not use, a shape that does not fit and text that is not JSON', async () => {
      await sentRow('ses-msg-7');
      for (const inner of [
        sesEvent('Send', 'ses-msg-7'),
        sesEvent('DeliveryDelay', 'ses-msg-7'),
        sesEvent('Open', 'ses-msg-7'),
        sesEvent('SomethingNew', 'ses-msg-7'),
        JSON.stringify({ eventType: 'Bounce', mail: { messageId: 'ses-msg-7' } }),
        JSON.stringify({
          eventType: 'Bounce',
          mail: { messageId: 'ses-msg-7' },
          bounce: { bounceType: 'Odd' },
        }),
        JSON.stringify({ eventType: 'Delivery', mail: { messageId: 'bad id with spaces' } }),
        JSON.stringify({ eventType: 'Delivery', mail: {} }),
        JSON.stringify({ eventType: 'Delivery' }),
        JSON.stringify(['Delivery']),
        'null',
        'not json',
        '',
      ]) {
        expect((await post(note(inner))).statusCode).toBe(204);
      }
      expect((await row('ses-msg-7'))?.status).toBe('sent');
      expect(await events()).toEqual([]);
      expect(lines.length).toBeGreaterThan(0);
    });
  });

  describe('the same SNS message twice', () => {
    it('marks and records once, and queues the subscriber once', async () => {
      await sentRow('ses-msg-8');
      const message = note(
        sesEvent('Bounce', 'ses-msg-8', { bounce: { bounceType: 'Transient' } }),
      );
      expect((await post(message)).statusCode).toBe(204);
      const first = await row('ses-msg-8');
      expect((await post(message)).statusCode).toBe(204);
      expect((await post(message)).statusCode).toBe(204);
      expect((await row('ses-msg-8'))?.updatedAt).toEqual(first?.updatedAt);
      expect(await events()).toHaveLength(1);
      expect(await queuedJobs(t.app)).toHaveLength(1);
    });

    it('records two events for two different messages about one email', async () => {
      await sentRow('ses-msg-9');
      await post(note(sesEvent('Delivery', 'ses-msg-9')));
      await post(note(sesEvent('Complaint', 'ses-msg-9')));
      expect((await events()).map((e) => e.name)).toEqual(['email_complained', 'email_delivered']);
      expect((await row('ses-msg-9'))?.status).toBe('delivered');
    });
  });

  describe('a forged or unwanted message changes nothing, with one fixed answer', () => {
    const valid = () => note(sesEvent('Delivery', 'ses-msg-10'));
    const attempts: [string, () => unknown][] = [
      ['an unsigned message', () => ({ ...valid(), Signature: undefined })],
      ['no certificate address', () => ({ ...valid(), SigningCertURL: undefined })],
      ['a changed body', () => ({ ...valid(), Message: sesEvent('Complaint', 'ses-msg-10') })],
      [
        'a signature of another key',
        () => signedSns(stranger, { Message: sesEvent('Delivery', 'ses-msg-10') }),
      ],
      ['an unknown signature version', () => ({ ...valid(), SignatureVersion: '3' })],
      ['a version claimed but not used', () => ({ ...valid(), SignatureVersion: '1' })],
      ['a signature that is not base64', () => ({ ...valid(), Signature: 'not base64!' })],
      ['a type that is not SNS’s', () => ({ ...valid(), Type: 'Evil' })],
      ['a message id that is not a UUID', () => ({ ...valid(), MessageId: 'ses-msg-10' })],
      ['a field of the wrong type', () => ({ ...valid(), Message: { Delivery: 1 } })],
      [
        'another topic’s message, genuinely signed',
        () =>
          note(sesEvent('Delivery', 'ses-msg-10'), {
            TopicArn: 'arn:aws:sns:us-east-1:123456789012:other',
          }),
      ],
      [
        'a message more than an hour old',
        () =>
          note(sesEvent('Delivery', 'ses-msg-10'), {
            Timestamp: new Date(Date.now() - 2 * 3_600_000).toISOString(),
          }),
      ],
      [
        'a message from the future',
        () =>
          note(sesEvent('Delivery', 'ses-msg-10'), {
            Timestamp: new Date(Date.now() + 3_600_000).toISOString(),
          }),
      ],
      ['a timestamp that is not a time', () => ({ ...valid(), Timestamp: 'yesterday' })],
      [
        'a certificate at the attacker’s host',
        () =>
          signedSns(stranger, {
            Message: sesEvent('Delivery', 'ses-msg-10'),
            SigningCertURL: 'https://evil.test/SimpleNotificationService-0.pem',
          }),
      ],
      [
        'a certificate at a lookalike host',
        () =>
          signedSns(stranger, {
            Message: sesEvent('Delivery', 'ses-msg-10'),
            SigningCertURL:
              'https://sns.us-east-1.amazonaws.com.evil.test/SimpleNotificationService-0.pem',
          }),
      ],
      [
        'a certificate over http',
        () =>
          signedSns(sns, {
            Message: sesEvent('Delivery', 'ses-msg-10'),
            SigningCertURL: CERT_URL.replace('https', 'http'),
          }),
      ],
      ['a JSON array', () => [valid()]],
      ['an empty object', () => ({})],
    ];

    it.each(attempts)('refuses %s', async (_name, make) => {
      await sentRow('ses-msg-10');
      http.calls.length = 0;
      const res = await post(make());
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ code: 'unauthenticated' });
      expect((await row('ses-msg-10'))?.status).toBe('sent');
      expect(await events()).toEqual([]);
      // the answer is the same sentence whatever was wrong, and repeats nothing sent
      expect(res.body).not.toMatch(/ses-msg-10|evil|signature|topic|certificate/i);
      // and no address other than Amazon's own SNS host was ever fetched
      expect(refusals().every((c) => c.url === CERT_URL)).toBe(true);
      expect(refusals().length).toBeLessThanOrEqual(1);
    });

    it('fetches nothing at all for a wrong topic, an old message or an attacker’s certificate', async () => {
      http.calls.length = 0;
      for (const make of [attempts[10], attempts[11], attempts[14], attempts[15], attempts[16]]) {
        await post(make?.[1]());
      }
      expect(http.calls).toHaveLength(0);
    });

    it('answers a body that is not JSON with 400, and one of another type with 415', async () => {
      expect((await post('not json')).statusCode).toBe(400);
      expect((await post('')).statusCode).toBe(400);
      const res = await post(valid(), { 'content-type': 'text/html' });
      expect(res.statusCode).toBe(415);
    });

    it('refuses a body over 256 KB before reading it', async () => {
      await sentRow('ses-msg-11');
      const huge = JSON.stringify({ ...valid(), Message: 'x'.repeat(300 * 1024) });
      const res = await post(huge);
      expect(res.statusCode).toBe(413);
      expect((await row('ses-msg-11'))?.status).toBe('sent');
      // a signed message with a huge Message field is refused by the same limit
      expect((await post(note('y'.repeat(300 * 1024)))).statusCode).toBe(413);
    });

    it('accepts SNS’s text/plain and also application/json', async () => {
      await sentRow('ses-msg-12');
      const res = await post(note(sesEvent('Delivery', 'ses-msg-12')), {
        'content-type': 'application/json',
      });
      expect(res.statusCode).toBe(204);
      expect((await row('ses-msg-12'))?.status).toBe('delivered');
    });

    it('asks SNS to send again (503) when the certificate cannot be fetched, never accepting', async () => {
      await sentRow('ses-msg-13');
      const message = note(sesEvent('Delivery', 'ses-msg-13'), { SigningCertURL: GONE });
      const res = await post(message);
      expect(res.statusCode).toBe(503);
      expect(res.json()).toMatchObject({ code: 'unavailable' });
      expect((await row('ses-msg-13'))?.status).toBe('sent');
      expect(await events()).toEqual([]);
    });
  });

  describe('confirming the subscription', () => {
    const confirm = (fields: Partial<SnsFields> = {}) =>
      signedSns(sns, {
        Message: 'You have chosen to subscribe',
        Type: 'SubscriptionConfirmation',
        ...fields,
      });
    const gets = () => http.calls.filter((c: HttpRequest) => c.url === SUBSCRIBE_URL);

    it('follows the address, once, after the signature passes', async () => {
      http.calls.length = 0;
      expect((await post(confirm())).statusCode).toBe(204);
      expect(gets()).toHaveLength(1);
      expect(gets()[0]).toMatchObject({ redirect: 'error', retries: 0 });
    });

    it('follows nothing for a forged confirmation, whatever its address says', async () => {
      http.calls.length = 0;
      const forged = signedSns(stranger, { Message: 'm', Type: 'SubscriptionConfirmation' });
      expect((await post(forged)).statusCode).toBe(401);
      expect((await post({ ...confirm(), Signature: 'AAAA' })).statusCode).toBe(401);
      expect(http.calls).toHaveLength(0);
    });

    it('never follows an address that is not SNS’s own, even in a genuinely signed message', async () => {
      http.calls.length = 0;
      for (const url of [
        'https://evil.test/?Action=ConfirmSubscription',
        'https://sns.us-east-1.amazonaws.com.evil.test/?Action=ConfirmSubscription&TopicArn=x&Token=y',
        SUBSCRIBE_URL.replace('https', 'http'),
        SUBSCRIBE_URL.replace('ConfirmSubscription', 'Unsubscribe'),
      ]) {
        expect((await post(confirm({ SubscribeURL: url }))).statusCode).toBe(401);
      }
      expect(http.calls).toHaveLength(0);
    });

    it('asks SNS to send again when the address cannot be followed', async () => {
      const failing = SUBSCRIBE_URL.replace('made-up-token', 'broken');
      http.calls.length = 0;
      const res = await post(confirm({ SubscribeURL: failing }));
      expect(res.statusCode).toBe(503);
    });

    it('acknowledges an unsubscription without following its address', async () => {
      http.calls.length = 0;
      const res = await post(confirm({ Type: 'UnsubscribeConfirmation' }));
      expect(res.statusCode).toBe(204);
      expect(gets()).toHaveLength(0);
    });
  });

  describe('what is logged', () => {
    it('is a closed reason code, and never the body, a signature, an address or an id', async () => {
      await sentRow('ses-msg-14');
      await post(
        note(sesEvent('Delivery', 'ses-msg-14'), {
          TopicArn: 'arn:aws:sns:us-east-1:123456789012:other',
        }),
      );
      await post(
        note(
          sesEvent('Open', 'ses-msg-14', {
            mail: { messageId: 'ses-msg-14', destination: ['mia@example.test'] },
          }),
        ),
      );
      const good = note(
        sesEvent('Bounce', 'ses-msg-14', {
          bounce: {
            bounceType: 'Permanent',
            bouncedRecipients: [{ emailAddress: 'mia@example.test' }],
          },
        }),
      );
      await post(good);
      const text = JSON.stringify(lines);
      expect(text).toContain('topic');
      expect(text).toContain('ignored');
      for (const secret of [
        'ses-msg-14',
        'mia@example',
        good.Signature,
        good.MessageId,
        CERT_URL,
        'made-up-ses-events',
        FIELDS.secretAccessKey,
        'Delivery',
      ]) {
        expect(text).not.toContain(secret);
      }
    });
  });

  describe('while the service is off or has no topic', () => {
    it('is not there, and reads and fetches nothing', async () => {
      await sentRow('ses-msg-15');
      http.calls.length = 0;
      await setFields(ctx(), 'ses', { ...FIELDS, topicArn: '' });
      expect((await post(note(sesEvent('Delivery', 'ses-msg-15')))).statusCode).toBe(404);
      expect((await post('not json')).statusCode).toBe(404);
      await setFields(ctx(), 'ses', { ...FIELDS, topicArn: TOPIC });
      await turnOff(ctx(), 'ses');
      expect((await post(note(sesEvent('Delivery', 'ses-msg-15')))).statusCode).toBe(404);
      await turnOn(ctx(), 'ses');
      expect((await row('ses-msg-15'))?.status).toBe('sent');
      expect(http.calls).toHaveLength(0);
    });
  });
});
