import { Readable } from 'node:stream';
import { inspect } from 'node:util';
import { defineProduct } from '@buffcore/config';
import { runSeeds } from '@buffcore/db';
import { type Actor, defineModule, fakeHttp } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { setFields, turnOff, turnOn } from '../ops/services-admin.ts';
import { receiveRawMail } from '../receive-raw-mail.ts';
import { INBOUND_PATH, inboundLimits } from './inbound.ts';
import { type InboundMail, onInboundMail } from './inbound-points.ts';
import { MAX_TRIES } from './inbound-seen.ts';
import { INBOUND_MAX_BYTES, proves } from './inbound-source.ts';
import { CERT_URL, madeUpSns, NOW, SUBSCRIBE_URL, signedSns, TOPIC } from './test/sns-fixture.ts';

const product = defineProduct({
  name: 'test',
  buffcore: '0.5.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
});

const SECRET = 'a-made-up-shared-secret-0123456789';
const owner: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
const GONE = 'https://sns.us-east-1.amazonaws.com/SimpleNotificationService-gone.pem';
const sns = madeUpSns();
const stranger = madeUpSns();
const http = fakeHttp({
  [`GET ${CERT_URL}`]: { body: sns.pem },
  [`GET ${GONE}`]: { status: 500, body: '' },
  [`GET ${SUBSCRIBE_URL}`]: { body: '<ConfirmSubscriptionResponse/>' },
});

/** What the extension does with a mail; each test sets it. */
let answer: (
  ctx: Parameters<Parameters<typeof onInboundMail.add>[0]>[0],
  mail: InboundMail,
) => Promise<void>;
const heard: InboundMail[] = [];
const listening = defineModule({
  key: 'listening',
  description: 'An extension that answers the inbound mail hook.',
  contributes: [
    onInboundMail.add(async (ctx, mail) => {
      heard.push(mail);
      await answer(ctx, mail);
    }),
  ],
});

const MINE = 'secretphrase';
const letter = (id: string | null, extra = '', body = `the body ${MINE}`) =>
  `${id ? `Message-ID: <${id}@x.test>\r\n` : ''}From: sender@example.test\r\nSubject: private words\r\n${extra}\r\n${body}`;

describe('inbound mail, the seam', () => {
  let t: TestApp;
  const ctx = () => t.app.ctx({ actor: owner });
  const sql = <R>(query: string) => t.app.orm.em.fork().execute<R[]>(query);
  const lines: unknown[][] = [];
  const events = () =>
    sql<{
      name: string;
      props: Record<string, unknown>;
      account_id: string | null;
      subject_id: string | null;
    }>('select name, props, account_id, subject_id from events order by name');
  const seen = () =>
    sql<{ state: string; attempts: number }>('select state, attempts from notification_inbound');

  async function use(source: 'ses' | 'post' | null) {
    await turnOff(ctx(), 'inbound').catch(() => undefined);
    if (source === 'post') await setFields(ctx(), 'inbound', { source, sharedSecret: SECRET });
    if (source === 'ses') await setFields(ctx(), 'inbound', { source, topicArn: TOPIC });
    if (source) await turnOn(ctx(), 'inbound');
  }
  const post = (
    body: string | Buffer,
    headers: Record<string, string | undefined> = {},
    url = `${INBOUND_PATH}/post`,
  ) =>
    t.server.inject({
      method: 'POST',
      url,
      headers: Object.fromEntries(
        Object.entries({
          'content-type': 'message/rfc822',
          'x-inbound-secret': SECRET,
          'x-inbound-to': 'inbox@example.test',
          ...headers,
        }).filter(([, v]) => v !== undefined),
      ) as Record<string, string>,
      body: typeof body === 'string' ? Buffer.from(body) : body,
    });
  /** A body that streams past the ceiling, with no declared length. */
  const streamedPast = (headers: Record<string, string>) => {
    const chunk = Buffer.alloc(1024 * 1024, 'a');
    let sent = 0;
    return t.server.inject({
      method: 'POST',
      url: `${INBOUND_PATH}/post`,
      headers: { 'content-type': 'message/rfc822', 'x-inbound-to': 'a@example.test', ...headers },
      payload: Readable.from(
        (async function* () {
          while (sent <= INBOUND_MAX_BYTES) {
            sent += chunk.length;
            yield chunk;
          }
        })(),
      ),
    });
  };
  const postSes = (message: unknown) =>
    t.server.inject({
      method: 'POST',
      url: `${INBOUND_PATH}/ses`,
      headers: { 'content-type': 'text/plain; charset=UTF-8' },
      body: typeof message === 'string' ? message : JSON.stringify(message),
    });
  const received = (mail: string, extra: object = {}, encoding?: string) =>
    JSON.stringify({
      notificationType: 'Received',
      mail: { messageId: 'ses-own-id' },
      receipt: {
        recipients: ['inbox@example.test', 'other@example.test'],
        spamVerdict: { status: 'PASS' },
        virusVerdict: { status: 'FAIL' },
        ...(encoding ? { action: { type: 'SNS', encoding } } : {}),
      },
      content: encoding === 'BASE64' ? Buffer.from(mail).toString('base64') : mail,
      ...extra,
    });
  const note = (message: string, fields: object = {}) =>
    signedSns(sns, { Message: message, ...fields });

  beforeAll(async () => {
    t = await createTestApp({ modules: [...buffcoreModules(product), listening], product, http });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    const child = t.app.log.child.bind(t.app.log);
    vi.spyOn(t.app.log, 'child').mockImplementation((...args: Parameters<typeof child>) => {
      const logger = child(...args);
      for (const level of ['info', 'warn', 'error'] as const) {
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
    await sql('delete from notification_inbound');
    await sql('delete from events');
    heard.length = 0;
    lines.length = 0;
    answer = async () => undefined;
    await use('post');
  });

  it('has the table its migration makes: the entity and the migration agree', async () => {
    const update = await t.app.orm.schema.getUpdateSchemaSQL({ wrap: false, dropTables: false });
    expect(update).not.toContain('notification_inbound');
  });

  describe('the proof, before the body is read', () => {
    it('answers 404 on both routes while the service is off, and for the source that is not on', async () => {
      await use(null);
      expect((await post(letter('a'))).statusCode).toBe(404);
      expect((await postSes('{}')).statusCode).toBe(404);
      await use('post');
      expect((await postSes('{}')).statusCode).toBe(404);
      await use('ses');
      expect((await post(letter('a'))).statusCode).toBe(404);
      expect(heard).toEqual([]);
    });

    it('refuses a missing or wrong secret with 401, and never reads a secret from the address', async () => {
      for (const headers of [
        { 'x-inbound-secret': undefined },
        { 'x-inbound-secret': 'wrong' },
        { 'x-inbound-secret': `${SECRET}x` },
      ]) {
        const res = await post(letter('a'), headers);
        expect(res.statusCode).toBe(401);
        expect(res.body).not.toContain(MINE);
      }
      const inQuery = await post(
        letter('a'),
        { 'x-inbound-secret': undefined },
        `${INBOUND_PATH}/post?secret=${SECRET}&x-inbound-secret=${SECRET}`,
      );
      expect(inQuery.statusCode).toBe(401);
      expect(heard).toEqual([]);
      // with the header, a query string changes nothing
      expect((await post(letter('b'), {}, `${INBOUND_PATH}/post?secret=other`)).statusCode).toBe(
        204,
      );
      expect(heard).toHaveLength(1);
    });

    it('compares the secret by hash, so length and prefix do not matter', () => {
      expect(proves(SECRET, SECRET)).toBe(true);
      expect(proves(SECRET.slice(0, 10), SECRET)).toBe(false);
      expect(proves(`${SECRET}0`, SECRET)).toBe(false);
      expect(proves('', SECRET)).toBe(false);
      expect(proves(undefined, SECRET)).toBe(false);
      expect(proves([SECRET], SECRET)).toBe(false);
    });

    it('answers a missing or wrong secret with 401 whatever the size of the body: it is not read', async () => {
      for (const secret of [undefined, 'wrong', `${SECRET}x`]) {
        const headers = { 'x-inbound-secret': secret };
        expect((await post(Buffer.alloc(INBOUND_MAX_BYTES + 1, 'a'), headers)).statusCode).toBe(
          401,
        );
        expect((await streamedPast(secret ? { 'x-inbound-secret': secret } : {})).statusCode).toBe(
          401,
        );
      }
      expect(heard).toEqual([]);
    });

    it('answers 404 for an oversized body while the service is off, on both routes', async () => {
      await use(null);
      expect((await post(Buffer.alloc(INBOUND_MAX_BYTES + 1, 'a'))).statusCode).toBe(404);
      expect((await streamedPast({ 'x-inbound-secret': SECRET })).statusCode).toBe(404);
      const big = 'x'.repeat(256 * 1024 + 10);
      expect((await postSes(big)).statusCode).toBe(404);
      await use('post');
      // the SES route while another source is on
      expect((await postSes(big)).statusCode).toBe(404);
    });

    it('refuses a body over the ceiling by its declared length, and one that streams past it', async () => {
      const declared = await post(Buffer.alloc(INBOUND_MAX_BYTES + 1, 'a'));
      expect(declared.statusCode).toBe(413);
      expect(declared.body).not.toContain('aaaa');
      const chunk = Buffer.alloc(1024 * 1024, 'a');
      let sent = 0;
      const streamed = Readable.from(
        (async function* () {
          while (sent <= INBOUND_MAX_BYTES) {
            sent += chunk.length;
            yield chunk;
          }
        })(),
      );
      const res = await t.server.inject({
        method: 'POST',
        url: `${INBOUND_PATH}/post`,
        headers: {
          'content-type': 'message/rfc822',
          'x-inbound-secret': SECRET,
          'x-inbound-to': 'a@example.test',
        },
        payload: streamed,
      });
      expect(res.statusCode).toBe(413);
      expect(heard).toEqual([]);
    });
  });

  describe('what the hook receives', () => {
    it('hands a proved mail over once: the envelope, the three headers, the provider’s verdicts and the bytes', async () => {
      const mail = letter(
        'one',
        'In-Reply-To: <earlier@x.test>\r\nReferences: <root@x.test> <earlier@x.test>\r\n',
      );
      const res = await receiveRawMail(t, mail, {
        to: ['inbox@example.test', 'copy@example.test'],
        spam: 'fail',
        virus: 'pass',
        secret: SECRET,
      });
      expect(res.statusCode).toBe(204);
      expect(heard).toHaveLength(1);
      const got = heard[0] as InboundMail;
      expect(got).toMatchObject({
        service: 'post',
        envelopeTo: ['inbox@example.test', 'copy@example.test'],
        messageId: '<one@x.test>',
        inReplyTo: '<earlier@x.test>',
        references: ['<root@x.test>', '<earlier@x.test>'],
        verdicts: { spam: 'fail', virus: 'pass' },
      });
      expect(got.raw.bytes().toString()).toBe(mail);
      expect(Math.abs(got.receivedAt.getTime() - Date.now())).toBeLessThan(10_000);
      expect(await events()).toEqual([
        {
          name: 'inbound_mail_received',
          props: { service: 'post', size: 'small' },
          account_id: null,
          subject_id: null,
        },
      ]);
      expect(await seen()).toEqual([{ state: 'done', attempts: 0 }]);
    });

    it('keeps the bytes out of anything printed, logged or serialized', async () => {
      await post(letter('print'));
      const raw = (heard[0] as InboundMail).raw;
      expect(String(raw)).toBe('[redacted]');
      expect(inspect(raw)).toBe('[redacted]');
      expect(inspect(heard[0])).not.toContain(MINE);
      expect(JSON.stringify(heard[0])).not.toContain(MINE);
      expect(JSON.stringify(heard[0])).toContain('[redacted]');
      expect(`${raw.size}`).toBe(`${letter('print').length}`);
    });

    it('takes verdicts only from the provider, never from a header inside the mail', async () => {
      await post(
        letter('v', 'X-Spam-Status: No\r\nX-Virus-Scanned: clean\r\nX-Inbound-Spam: pass\r\n'),
      );
      expect((heard[0] as InboundMail).verdicts).toEqual({});
      await post(letter('v2'), { 'x-inbound-spam': 'whatever', 'x-inbound-virus': 'PASS' });
      expect((heard[1] as InboundMail).verdicts).toEqual({ spam: 'unknown', virus: 'pass' });
    });

    it('gives a mail with no usable Message-ID one made from its bytes, the same for the same bytes', async () => {
      await post(letter(null));
      await post(letter(null));
      await post(letter(null, 'Message-ID: <a@x.test>\r\nMessage-ID: <b@x.test>\r\n'));
      await post(letter(null, 'Message-ID: not an id\r\n'));
      expect(heard.map((m) => m.messageId.endsWith('@inbound.invalid>'))).toEqual([
        true,
        true,
        true,
      ]);
      expect(heard).toHaveLength(3);
      expect(heard[0]?.messageId).not.toBe(heard[1]?.messageId);
    });

    it('still hands over a mail whose headers are malformed, with that field absent', async () => {
      await post(letter('m', 'In-Reply-To: <bad\u0000id@x.test>\r\nReferences: <ok@x.test>\r\n'));
      const got = heard[0] as InboundMail;
      expect(got.inReplyTo).toBeUndefined();
      expect(got.references).toEqual(['<ok@x.test>']);
    });

    it('answers 2xx for an address nobody owns: the hook decides', async () => {
      answer = async () => undefined;
      expect(
        (await post(letter('nobody'), { 'x-inbound-to': 'nobody@example.test' })).statusCode,
      ).toBe(204);
      expect(heard[0]?.envelopeTo).toEqual(['nobody@example.test']);
    });
  });

  describe('refused after the proof, with one sentence and a closed event', () => {
    const refusals = async () =>
      (await events()).filter((e) => e.name === 'inbound_mail_refused').map((e) => e.props);

    it('refuses a header block over its cap (the kind is shape)', async () => {
      const res = await post(`Subject: ${'a'.repeat(70_000)}\r\n\r\nbody`);
      expect(res.statusCode).toBe(422);
      expect(res.json()).toMatchObject({ code: 'inbound_refused' });
      expect(res.body).not.toContain('aaaa');
      expect(await refusals()).toEqual([{ service: 'post', kind: 'shape' }]);
      expect(heard).toEqual([]);
    });

    it('refuses a missing, malformed or too long envelope recipient list', async () => {
      for (const to of [
        undefined,
        ' ',
        'a b@example.test',
        'a@example.test,',
        `a@example.test,${'x'.repeat(400)}@example.test`,
        Array.from({ length: 101 }, (_, i) => `r${i}@example.test`).join(','),
      ]) {
        expect(
          (await post(letter('r'), { 'x-inbound-to': to })).statusCode,
          String(to).slice(0, 20),
        ).toBe(422);
      }
      expect((await post('')).statusCode).toBe(422);
      expect(heard).toEqual([]);
    });
  });

  describe('exactly once', () => {
    it('drops a byte-identical repeat (a provider’s retry) before the hook, with 2xx and no second event', async () => {
      expect((await post(letter('twice'))).statusCode).toBe(204);
      expect((await post(letter('twice'))).statusCode).toBe(204);
      expect(heard).toHaveLength(1);
      expect(await events()).toHaveLength(1);
      expect(lines.some((l) => JSON.stringify(l).includes('inbound duplicate'))).toBe(true);
      expect(await seen()).toHaveLength(1);
    });

    it('does not let one sender’s Message-ID hide another mail that has the same one', async () => {
      const id = 'notify-124';
      expect(
        (await post(letter(id, '', 'to nobody'), { 'x-inbound-to': 'nobody@unowned.test' }))
          .statusCode,
      ).toBe(204);
      expect(
        (await post(letter(id, '', 'to the victim'), { 'x-inbound-to': 'victim@tenant.test' }))
          .statusCode,
      ).toBe(204);
      expect(heard.map((m) => m.envelopeTo)).toEqual([
        ['nobody@unowned.test'],
        ['victim@tenant.test'],
      ]);
    });

    it('hands over one mail sent to two tenants twice, and a retry of either once', async () => {
      const mail = letter('fanout');
      const one = { 'x-inbound-to': 'a@tenant-one.test' };
      const two = { 'x-inbound-to': 'b@tenant-two.test' };
      for (const to of [one, two, one, two]) expect((await post(mail, to)).statusCode).toBe(204);
      expect(heard.map((m) => m.envelopeTo)).toEqual([
        ['a@tenant-one.test'],
        ['b@tenant-two.test'],
      ]);
      // the same recipients in another order are the same mail
      const both = (list: string) => post(letter('order'), { 'x-inbound-to': list });
      await both('a@x.test,b@x.test');
      await both('b@x.test,a@x.test');
      expect(heard).toHaveLength(3);
    });

    it('ends a hook that is stuck in a query at its budget, not when the query ends', async () => {
      inboundLimits.hookBudgetMs = 100;
      try {
        answer = async (c) => {
          await c.em.execute('select pg_sleep(3)');
        };
        const started = Date.now();
        expect((await post(letter('stuck'))).statusCode).toBe(503);
        expect(Date.now() - started).toBeLessThan(1500);
      } finally {
        inboundLimits.hookBudgetMs = 30_000;
      }
    });

    it('runs the hook once when two posts of the same mail arrive at once', async () => {
      answer = () => new Promise((resolve) => setTimeout(resolve, 150));
      const [a, b] = await Promise.all([post(letter('race')), post(letter('race'))]);
      expect([a.statusCode, b.statusCode]).toEqual([204, 204]);
      expect(heard).toHaveLength(1);
      expect(await events()).toHaveLength(1);
    });

    it('commits the hook’s own writes with the claim, and rolls both back when it throws', async () => {
      answer = async (c, mail) => {
        await c.em.execute(
          `insert into notification_inbound (key, state, attempts, at) values ('marker', 'done', 0, now())`,
        );
        if (mail.messageId === '<boom@x.test>')
          throw new Error(`the mail said ${MINE} to ana@example.test`);
      };
      const boom = await post(letter('boom'));
      expect(boom.statusCode).toBe(503);
      expect(boom.body).not.toContain(MINE);
      expect(boom.body).not.toContain('ana@');
      expect(await seen()).toEqual([{ state: 'failed', attempts: 1 }]);
      expect(await events()).toEqual([]);
      expect((await post(letter('fine'))).statusCode).toBe(204);
      expect((await seen()).sort((x, y) => x.state.localeCompare(y.state))).toHaveLength(3);
    });

    it('tries a failing mail again, counts each failure, and gives up after the last try', async () => {
      let fail = true;
      answer = async () => {
        if (fail) throw new Error('down');
      };
      for (let i = 1; i < MAX_TRIES; i++) {
        expect((await post(letter('poison'))).statusCode).toBe(503);
      }
      // the last try succeeds: handled, and a retry afterwards is a repeat
      fail = false;
      expect((await post(letter('poison'))).statusCode).toBe(204);
      expect(await seen()).toEqual([{ state: 'done', attempts: MAX_TRIES - 1 }]);
      expect((await post(letter('poison'))).statusCode).toBe(204);
      expect(heard).toHaveLength(MAX_TRIES);

      fail = true;
      for (let i = 0; i < MAX_TRIES; i++)
        expect((await post(letter('hopeless'))).statusCode).toBe(503);
      const calls = heard.length;
      expect((await post(letter('hopeless'))).statusCode).toBe(204);
      expect(heard).toHaveLength(calls);
      expect(
        (await events()).filter((e) => e.name === 'inbound_mail_refused').map((e) => e.props),
      ).toEqual([{ service: 'post', kind: 'gave_up' }]);
    });

    it('fails a hook that hangs past its budget, and rolls it back', async () => {
      inboundLimits.hookBudgetMs = 20;
      try {
        answer = () => new Promise(() => undefined);
        expect((await post(letter('slow'))).statusCode).toBe(503);
      } finally {
        inboundLimits.hookBudgetMs = 30_000;
      }
      expect(await seen()).toEqual([{ state: 'failed', attempts: 1 }]);
      expect(await events()).toEqual([]);
    });

    it('runs only so many hooks at a time and tells the next to try again', async () => {
      inboundLimits.maxActive = 2;
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      try {
        answer = () => gate;
        const first = [post(letter('many0')), post(letter('many1'))];
        await vi.waitFor(() => expect(heard.length).toBe(2), { timeout: 8000 });
        expect((await post(letter('many2'))).statusCode).toBe(503);
        release();
        expect((await Promise.all(first)).map((r) => r.statusCode)).toEqual([204, 204]);
        // the refused one was never claimed: its retry runs
        answer = async () => undefined;
        expect((await post(letter('many2'))).statusCode).toBe(204);
        expect(heard).toHaveLength(3);
      } finally {
        release();
        inboundLimits.maxActive = 4;
      }
    });

    it('forgets what is older than a week as mail arrives', async () => {
      await sql(
        `insert into notification_inbound (key, state, attempts, at) values ('old', 'done', 0, now() - interval '8 days'), ('recent', 'done', 0, now() - interval '6 days')`,
      );
      await post(letter('sweep'));
      expect(
        (await sql<{ key: string }>('select key from notification_inbound'))
          .map((r) => r.key)
          .sort(),
      ).toEqual(expect.arrayContaining(['recent']));
      expect(
        await sql<{ key: string }>(`select key from notification_inbound where key = 'old'`),
      ).toEqual([]);
    });
  });

  describe('Amazon SES through SNS', () => {
    beforeEach(async () => {
      await use('ses');
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(NOW);
    });
    afterEach(() => vi.useRealTimers());

    it('hands over a verified mail with SES’s envelope and verdicts, whether the content is text or base64', async () => {
      const mail = letter('ses1', 'X-Spam-Status: No\r\n');
      expect((await postSes(note(received(mail)))).statusCode).toBe(204);
      expect((await postSes(note(received(letter('ses2'), {}, 'BASE64')))).statusCode).toBe(204);
      expect(heard).toHaveLength(2);
      expect(heard[0]).toMatchObject({
        service: 'ses',
        envelopeTo: ['inbox@example.test', 'other@example.test'],
        messageId: '<ses1@x.test>',
        verdicts: { spam: 'pass', virus: 'fail' },
      });
      expect(heard[0]?.raw.bytes().toString()).toBe(mail);
      expect(heard[1]?.raw.bytes().toString()).toBe(letter('ses2'));
      expect(await events()).toMatchObject([
        { name: 'inbound_mail_received', props: { service: 'ses', size: 'small' } },
        { name: 'inbound_mail_received', props: { service: 'ses', size: 'small' } },
      ]);
    });

    it('treats the same mail through another source as another mail', async () => {
      await use('post');
      await post(letter('across'), { 'x-inbound-to': 'inbox@example.test,other@example.test' });
      await use('ses');
      await postSes(note(received(letter('across'))));
      expect(heard.map((m) => m.service)).toEqual(['post', 'ses']);
      expect(await seen()).toHaveLength(2);
    });

    it('drops the same notification posted twice', async () => {
      const message = note(received(letter('ses-dup')));
      await postSes(message);
      expect((await postSes(message)).statusCode).toBe(204);
      expect(heard).toHaveLength(1);
    });

    it('refuses a forged, foreign, old or malformed message with the same 401, before reading it', async () => {
      const bad = [
        signedSns(stranger, { Message: received(letter('f1')) }),
        note(received(letter('f2')), { TopicArn: 'arn:aws:sns:us-east-1:123456789012:another' }),
        note(received(letter('f3')), {
          Timestamp: new Date(Date.now() - 2 * 3_600_000).toISOString(),
        }),
        { ...note(received(letter('f4'))), Message: received(letter('f5')) },
        '{"not":"sns"}',
        'not json',
      ];
      for (const message of bad) expect((await postSes(message)).statusCode).toBe(401);
      expect(heard).toEqual([]);
      expect(await events()).toEqual([]);
    });

    it('refuses mail SES did not include (stored elsewhere) after the proof, with a closed event', async () => {
      const message = note(
        JSON.stringify({
          notificationType: 'Received',
          mail: {},
          receipt: { recipients: ['a@example.test'] },
        }),
      );
      const res = await postSes(message);
      expect(res.statusCode).toBe(422);
      expect(await events()).toMatchObject([
        { name: 'inbound_mail_refused', props: { service: 'ses', kind: 'unsupported' } },
      ]);
      expect(heard).toEqual([]);
    });

    it('refuses a received mail whose shape does not fit, or whose base64 is not base64', async () => {
      const noRecipients = note(
        JSON.stringify({ notificationType: 'Received', content: 'x', receipt: {} }),
      );
      expect((await postSes(noRecipients)).statusCode).toBe(422);
      expect(
        (await postSes(note(received('x', { content: '***not base64***' }, 'BASE64')))).statusCode,
      ).toBe(422);
      expect((await events()).map((e) => e.props)).toEqual([
        { service: 'ses', kind: 'shape' },
        { service: 'ses', kind: 'shape' },
      ]);
    });

    it('asks SNS to send it again when the certificate cannot be fetched, rather than refusing it', async () => {
      const res = await postSes(note(received(letter('later')), { SigningCertURL: GONE }));
      expect(res.statusCode).toBe(503);
      expect(heard).toEqual([]);
      expect(await seen()).toEqual([]);
    });

    it('acknowledges and ignores a verified notification that is not a received mail', async () => {
      for (const message of [
        JSON.stringify({ eventType: 'Delivery', mail: { messageId: 'x' } }),
        '{"notificationType":"Other"}',
        'plain text',
      ]) {
        expect((await postSes(note(message))).statusCode).toBe(204);
      }
      expect(heard).toEqual([]);
      expect(lines.some((l) => JSON.stringify(l).includes('inbound ignored'))).toBe(true);
    });

    it('follows a verified subscription confirmation once, and acknowledges an unsubscribe without following it', async () => {
      const before = http.calls.length;
      const confirmation = signedSns(sns, { Type: 'SubscriptionConfirmation', Message: 'confirm' });
      expect((await postSes(confirmation)).statusCode).toBe(204);
      expect(http.calls.slice(before).map((c) => c.url)).toContain(SUBSCRIBE_URL);
      const unsub = signedSns(sns, { Type: 'UnsubscribeConfirmation', Message: 'bye' });
      const calls = http.calls.length;
      expect((await postSes(unsub)).statusCode).toBe(204);
      expect(http.calls.length).toBe(calls);
    });
  });

  it('writes nothing of a mail to the log: no word, address, ID or secret', async () => {
    answer = async () => {
      throw new Error(`failed on ${MINE}`);
    };
    await post(letter('logged', 'X-Private: hush\r\n'), {
      'x-inbound-to': 'private.person@example.test',
    });
    await post(letter('logged2'), { 'x-inbound-secret': 'wrong-secret-value' });
    await post('Subject: x\r\n\r\nbody', { 'x-inbound-to': 'bad address' });
    answer = async () => undefined;
    await post(letter('logged'));
    await post(letter('logged3'));
    const text = JSON.stringify(lines);
    expect(lines.length).toBeGreaterThan(0);
    for (const word of [
      MINE,
      'private.person',
      'private words',
      'logged',
      'hush',
      'sender@example',
      SECRET,
      'wrong-secret-value',
    ]) {
      expect(text, word).not.toContain(word);
    }
  });

  it('answers 404 again when the service is switched off while it was serving', async () => {
    expect((await post(letter('before'))).statusCode).toBe(204);
    await use(null);
    expect((await post(letter('after'))).statusCode).toBe(404);
    expect(heard).toHaveLength(1);
  });
});

describe('the test helper', () => {
  it('sets the post source up itself and posts a raw mail to it', async () => {
    const t = await createTestApp({ modules: [...buffcoreModules(product), listening], product });
    try {
      await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
      heard.length = 0;
      answer = async () => undefined;
      expect((await receiveRawMail(t, letter('helper'))).statusCode).toBe(204);
      expect(
        (await receiveRawMail(t, Buffer.from(letter('helper2')), { to: 'a@example.test' }))
          .statusCode,
      ).toBe(204);
      expect(heard.map((m) => [m.service, m.messageId, m.envelopeTo])).toEqual([
        ['post', '<helper@x.test>', ['inbox@example.test']],
        ['post', '<helper2@x.test>', ['a@example.test']],
      ]);
      expect((await receiveRawMail(t, letter('nope'), { secret: 'wrong' })).statusCode).toBe(401);
    } finally {
      await closeAuth(t.app);
      await t.close();
    }
  });
});

describe('the server’s rate limit on inbound proofs', () => {
  it('counts refused proofs too: the post after the limit is 429, and a proved one under it is accepted', async () => {
    const t = await createTestApp({ modules: [...buffcoreModules(product), listening], product });
    try {
      await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
      heard.length = 0;
      answer = async () => undefined;
      expect((await receiveRawMail(t, letter('limit-ok'))).statusCode).toBe(204);
      const codes: number[] = [];
      for (let i = 0; i < 310 && !codes.includes(429); i++) {
        codes.push((await receiveRawMail(t, letter('limit-bad'), { secret: 'wrong' })).statusCode);
      }
      expect(codes.at(-1)).toBe(429);
      expect(codes.slice(0, -1).every((c) => c === 401)).toBe(true);
      expect(codes.length).toBeLessThanOrEqual(300);
      expect(heard).toHaveLength(1);
    } finally {
      await closeAuth(t.app);
      await t.close();
    }
  }, 60_000);
});
