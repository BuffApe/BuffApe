import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineProduct } from '@buffcore/config';
import { runSeeds } from '@buffcore/db';
import { defineEmail } from '@buffcore/emails';
import {
  type Actor,
  defineModule,
  fakeHttp,
  type HttpRequest,
  type OutgoingMail,
  sendMail,
} from '@buffcore/server';
import {
  createTestApp,
  drainJobs,
  queuedJobs,
  type TestApp,
  testEnv,
} from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { runTest, setFields, turnOff, turnOn } from '../ops/services-admin.ts';
import { notificationKinds } from './kinds.ts';
import { notify } from './notify.ts';
import { RESEND_URL, resend } from './providers/resend.ts';
import { SEND_JOB } from './send.ts';

/** This repository's test services, read before the tests below move `process.cwd()` to a temp folder. */
const repo = testEnv();
const services = Object.fromEntries(
  (
    [
      'DATABASE_URL',
      'REDIS_URL',
      'APE_S3_ENDPOINT',
      'APE_S3_ACCESS_KEY',
      'APE_S3_SECRET_KEY',
      'APE_S3_BUCKET',
    ] as const
  ).flatMap((key) => (repo[key] ? [[key, repo[key]]] : [])),
) as Record<string, string>;

const product = defineProduct({
  name: 'test',
  buffcore: '0.5.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
});

/** Made-up credentials: no provider issued them. */
const KEY = 're_made_up_0123456789';
const FROM = 'Test <hello@example.test>';
const owner: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
const mia = { kind: 'member', id: MINIMAL.member.id } as const;

const hello = defineEmail<Record<string, never>>({
  key: 'test.hello',
  subject: () => 'Hello',
  Body: () => 'Hello there.',
});
const kinds = defineModule({
  key: 'testing',
  description: 'A kind to send.',
  contributes: [
    notificationKinds.add({ 'test.hello': { to: ['member'], channels: ['email'], email: hello } }),
  ],
});

/** Resend as the fake answers it: the next reply, and every call made. */
let reply: { status: number; body: unknown } = { status: 200, body: { id: 're_msg_1' } };
const http = fakeHttp({ [`POST ${RESEND_URL}`]: () => reply });
const resendCalls = () => http.calls.filter((c) => c.url === RESEND_URL);
const bodyOf = (call: HttpRequest | undefined) => call?.body as Record<string, unknown>;

async function start(env: Record<string, string> = {}) {
  const t = await createTestApp({
    modules: [...buffcoreModules(product), kinds],
    product,
    http,
    env,
  });
  await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  return t;
}
const stop = async (t: TestApp | undefined) => {
  if (!t) return;
  await closeAuth(t.app);
  await t.close();
};
const rows = (t: TestApp) =>
  t.app.orm.em
    .fork()
    .execute<{ status: string; reason: string | null; message_id: string | null }[]>(
      'select status, reason, message_id from notifications',
    );
const sendHello = async (t: TestApp) => {
  await notify(t.app.ctx(), 'test.hello', mia, {});
  await drainJobs(t.app);
};

describe('email through the service that is on (test)', () => {
  let t: TestApp;
  const ctx = () => t.app.ctx({ actor: owner, locale: 'en' });

  beforeAll(async () => {
    t = await start();
  });
  afterAll(async () => stop(t));
  beforeEach(async () => {
    await t.app.orm.em.fork().execute('delete from notifications');
    t.app.outbox.length = 0;
    http.calls.length = 0;
    reply = { status: 200, body: { id: 're_msg_1' } };
  });

  it('keeps email in the outbox while no email service is on', async () => {
    await sendHello(t);
    expect(t.app.outbox.map((m) => m.to)).toEqual(['member@example.test']);
    expect(await rows(t)).toEqual([{ status: 'sent', reason: null, message_id: null }]);
    expect(resendCalls()).toEqual([]);
  });

  it("sends through Resend once it's on, with its key, and keeps Resend's message ID", async () => {
    await setFields(ctx(), 'resend', { apiKey: KEY, from: FROM });
    await turnOn(ctx(), 'resend');
    await sendHello(t);
    const [call] = resendCalls();
    expect(call?.headers?.authorization).toBe(`Bearer ${KEY}`);
    expect(call?.headers?.['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(bodyOf(call)).toMatchObject({
      from: FROM,
      to: ['member@example.test'],
      subject: 'Hello',
    });
    expect(bodyOf(call)?.html).toContain('Hello there.');
    expect(await rows(t)).toEqual([{ status: 'sent', reason: null, message_id: 're_msg_1' }]);
    expect(t.app.outbox).toEqual([]);
  });

  it("gives Resend the send job's key, so the job run again after a crash doesn't send twice", async () => {
    await notify(t.app.ctx(), 'test.hello', mia, {});
    const [job] = await queuedJobs(t.app, SEND_JOB);
    const db = t.app.orm.em.fork();
    const [kept] = await db.execute('select data from notifications');
    await drainJobs(t.app);
    // A crash before the commit leaves the job and its row as they were, and it runs again.
    await db.execute(
      `insert into buffcore_jobs (id, name, key, payload, locale, run_at)
       values (?, ?, ?, ?::jsonb, 'en', now())`,
      [job?.id, job?.name, job?.key, JSON.stringify(job?.payload)],
    );
    await db.execute(
      `update notifications set status = 'queued', message_id = null, data = ?::jsonb`,
      [JSON.stringify(kept?.data)],
    );
    await drainJobs(t.app);
    const keys = resendCalls().map((c) => c.headers?.['idempotency-key']);
    expect(keys).toEqual([job?.id, job?.id]);
  });

  it('threads an extension reply through sendMail and the active Resend service', async () => {
    expect(
      await sendMail(t.app, {
        to: 'reader@example.test',
        subject: 'Reply',
        html: '<p>Hi</p>',
        text: 'Hi',
        replyTo: 'thread@example.test',
        inReplyTo: '<parent@example.test>',
        references: ['<first@example.test>', '<parent@example.test>'],
      }),
    ).toBe('re_msg_1');
    expect(resendCalls()).toHaveLength(1);
    expect(bodyOf(resendCalls()[0])).toMatchObject({
      reply_to: 'thread@example.test',
      headers: {
        'In-Reply-To': '<parent@example.test>',
        References: '<first@example.test> <parent@example.test>',
      },
    });
    expect(t.app.outbox).toEqual([]);
  });

  it('passes bulk and marketing mail unsubscribe headers through the active sender', async () => {
    await setFields(ctx(), 'resend', { apiKey: KEY, from: FROM });
    await turnOn(ctx(), 'resend');
    const url = 'https://example.test/unsubscribe?token=a%2Fb&source=mail';
    expect(
      await sendMail(t.app, {
        to: 'reader@example.test',
        subject: 'Hi',
        html: '<p>Hi</p>',
        text: 'Hi',
        listUnsubscribe: { url, oneClick: true },
      }),
    ).toBe('re_msg_1');
    expect(resendCalls()).toHaveLength(1);
    expect(bodyOf(resendCalls()[0])?.headers).toEqual({
      'List-Unsubscribe': `<${url}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
    expect(t.app.outbox).toEqual([]);
  });

  it('refuses unsafe threading fields at sendMail before calling Resend', async () => {
    const invalid: Partial<OutgoingMail>[] = [
      ...['\r', '\n', '\r\n', '\0'].flatMap((newline) => [
        { replyTo: `thread@example.test${newline}Bcc: other@example.test` },
        { inReplyTo: `<parent@example.test>${newline}Bcc: other@example.test` },
        { references: [`<parent@example.test>${newline}Bcc: other@example.test`] },
        { references: ['<first@example.test>', `<parent@example.test>${newline}`] },
      ]),
      // a NUL inside the brackets passes the address checks: only its own check refuses it
      { inReplyTo: '<pa\0rent@example.test>' },
      { references: ['<pa\0rent@example.test>'] },
      { replyTo: 'a@example.test, b@example.test' },
      { replyTo: 'invalid' },
      { inReplyTo: 'parent@example.test' },
      { references: ['<missing-domain>'] },
    ];
    const provider = vi.spyOn(resend, 'send');
    try {
      for (const headers of invalid) {
        await expect(
          sendMail(t.app, {
            to: 'reader@example.test',
            subject: 'Hi',
            html: '<p>Hi</p>',
            text: 'Hi',
            ...headers,
          }),
        ).rejects.toThrow(Error);
      }
      expect(provider).not.toHaveBeenCalled();
      expect(resendCalls()).toEqual([]);
      expect(t.app.outbox).toEqual([]);
    } finally {
      provider.mockRestore();
    }
  });

  it("fails the row with Resend's reason, without the address", async () => {
    reply = {
      status: 422,
      body: { name: 'validation_error', message: 'Invalid `to`: member@example.test' },
    };
    await sendHello(t);
    const [row] = await rows(t);
    expect(row).toMatchObject({ status: 'failed', message_id: null });
    expect(row?.reason).toBe(
      'Resend refused the email (status 422, validation_error: Invalid `to`: [email])',
    );

    await t.app.orm.em.fork().execute('delete from notifications');
    reply = { status: 200, body: {} };
    await sendHello(t);
    expect((await rows(t))[0]?.reason).toBe('Resend answered without a message ID');
  });

  it("tests by sending to the Owner who runs it, in their language, and keeps Resend's refusal", async () => {
    const passed = await runTest(t.app.ctx({ actor: owner, locale: 'es' }), 'resend');
    expect(passed.lastTest).toMatchObject({ ok: true });
    const [call] = resendCalls();
    expect(bodyOf(call)).toMatchObject({ to: ['owner@example.test'] });
    expect(bodyOf(call)?.subject).toBe('Un correo de prueba de test');

    reply = { status: 401, body: 'not json' };
    const failed = await runTest(ctx(), 'resend');
    expect(failed.lastTest).toMatchObject({
      ok: false,
      reason: 'Resend refused the email (status 401)',
    });
  });

  it('refuses a test with no address to send it to', async () => {
    const stranger: Actor = { kind: 'operator', id: MINIMAL.account.id, roles: ['owner'] };
    const result = await runTest(t.app.ctx({ actor: stranger }), 'resend');
    expect(result.lastTest).toMatchObject({
      ok: false,
      reason: 'No email address to send the test to',
    });
    expect(resendCalls()).toEqual([]);
  });

  it('goes back to the outbox when Resend is turned off', async () => {
    await turnOff(ctx(), 'resend');
    await sendHello(t);
    expect(resendCalls()).toEqual([]);
    expect(t.app.outbox).toHaveLength(1);
  });
});

describe('email with no service on, outside tests', () => {
  let dev: TestApp | undefined;
  let prod: TestApp | undefined;
  let dir = '';

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ape-emails-'));
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await stop(dev);
    await stop(prod);
    await rm(dir, { recursive: true, force: true });
  });

  it('development writes the email to .ape/emails', async () => {
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    dev = await start({ ...services, APE_ENV: 'development', APE_LOG_LEVEL: 'fatal' });
    await sendHello(dev);
    const files = await readdir(join(dir, '.ape', 'emails'));
    expect(files).toHaveLength(1);
    const mail = JSON.parse(await readFile(join(dir, '.ape', 'emails', files[0] ?? ''), 'utf8'));
    expect(mail).toMatchObject({ to: 'member@example.test', subject: 'Hello' });
    expect(await rows(dev)).toEqual([{ status: 'sent', reason: null, message_id: null }]);
    expect(resendCalls()).toEqual([]);
  });

  it('production fails the row: no email service is on', async () => {
    // One app outside tests at a time: the shared database has few connections to spare.
    await stop(dev);
    dev = undefined;
    // Production's check refuses the test kit's made-up secrets: production from here on instead.
    prod = await start({ ...services, APE_LOG_LEVEL: 'fatal' });
    prod.app.env = { ...prod.app.env, APE_ENV: 'production' };
    await sendHello(prod);
    const [row] = await rows(prod);
    expect(row).toMatchObject({ status: 'failed', message_id: null });
    expect(row?.reason).toMatch(/^No email service is on/);
  });
});
