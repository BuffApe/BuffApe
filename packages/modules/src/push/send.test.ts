import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { App, NotificationRecipient } from '@buffcore/server';
import { drainJobs, queuedJobs, type TestApp, testEnv } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { notify } from '../notifications/notify.ts';
import { SEND_JOB } from '../notifications/send.ts';
import { fakePushes } from './fake.ts';
import { sendPush } from './send.ts';
import { DEVICE, mia, olivia, pushApp, sent, servicesOn, tablet } from './testing.ts';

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

import { registerToken } from './tokens.ts';

const member: NotificationRecipient = { kind: 'member', id: MINIMAL.member.id };
const operator: NotificationRecipient = { kind: 'operator', id: MINIMAL.owner.id };
const device: NotificationRecipient = { kind: 'device', id: DEVICE };

const subscription = (name: string) => ({
  endpoint: `https://push.example.test/${name}`,
  keys: { p256dh: 'made-up-p256dh', auth: 'made-up-auth' },
});

describe('sending push', () => {
  let t: TestApp;
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const register = async (headers: Record<string, string>, body: object) => {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/push/tokens',
      headers,
      payload: body,
    });
    expect(res.statusCode).toBe(200);
    return (res.json() as { id: string }).id;
  };
  /** Notify one recipient by push, run the send job, and read the row it left. */
  const push = async (to: NotificationRecipient) => {
    await sql('delete from notifications');
    await notify(t.app.ctx(), 'test.note_ready', to, { title: 'Plan' });
    await drainJobs(t.app);
    const [row] = await sql<{ status: string; reason: string | null }>(
      'select status, reason from notifications where recipient_id = ?',
      [to.id],
    );
    return row;
  };
  const tokenValues = async () =>
    (await sql<{ value: string }>('select value from push_tokens order by value')).map(
      (r) => r.value,
    );

  beforeAll(async () => {
    t = await pushApp();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(async () => {
    await sql('delete from notifications');
    await sql('delete from push_tokens');
    sent.length = 0;
    fakePushes(t.app).length = 0;
    await servicesOn(t);
  });

  it("sends each token through its kind's provider, in the recipient's language", async () => {
    await servicesOn(t, 'test-fcm', 'test-apns', 'test-web');
    await register(mia, { kind: 'fcm', token: 'android-1' });
    await register(mia, { kind: 'apns', token: 'iphone-1' });
    await register(mia, { kind: 'web', subscription: subscription('mia') });
    expect(await push(member)).toEqual({ status: 'sent', reason: null });
    expect(sent.map((s) => [s.key, s.token.kind])).toEqual([
      ['test-fcm', 'fcm'],
      ['test-apns', 'apns'],
      ['test-web', 'web'],
    ]);
    expect(sent[0]?.token.value).toBe('android-1');
    expect(JSON.parse(sent[2]?.token.value ?? '')).toEqual(subscription('mia'));
    expect(sent[0]?.message).toMatchObject({ title: 'Your note Plan is ready', link: '/notes' });
    expect(fakePushes(t.app)).toEqual([]);
  });

  it("gives each provider the send job's key as its dedup key", async () => {
    await servicesOn(t, 'test-fcm', 'test-apns', 'test-web');
    await register(mia, { kind: 'fcm', token: 'android-1' });
    await register(mia, { kind: 'apns', token: 'iphone-1' });
    await register(mia, { kind: 'web', subscription: subscription('mia') });
    await notify(t.app.ctx(), 'test.note_ready', member, { title: 'Plan' });
    const [job] = await queuedJobs(t.app, SEND_JOB);
    await drainJobs(t.app);
    expect(sent.map((s) => s.message.idempotencyKey)).toEqual([job?.id, job?.id, job?.id]);
  });

  it('gives the link as a full URL on the app, or on the console for an operator', async () => {
    await servicesOn(t, 'test-web');
    await register(mia, { kind: 'web', subscription: subscription('mia') });
    await register(olivia, { kind: 'web', subscription: subscription('olivia') });
    await push(member);
    await push(operator);
    expect(sent.map((s) => [s.message.link, s.message.url])).toEqual([
      ['/notes', `${t.app.env.APE_APP_URL}/notes`],
      ['/notes', `${t.app.env.APE_ADMIN_URL}/notes`],
    ]);
  });

  it("doesn't send a kind whose service is off, and its row says so", async () => {
    await servicesOn(t, 'test-fcm');
    await register(mia, { kind: 'fcm', token: 'android-1' });
    await register(mia, { kind: 'apns', token: 'iphone-1' });
    // One token sent: the row is sent, and says which kind wasn't.
    expect(await push(member)).toEqual({ status: 'sent', reason: 'off:apns' });
    expect(sent.map((s) => s.key)).toEqual(['test-fcm']);

    await register(olivia, { kind: 'web', subscription: subscription('olivia') });
    expect(await push(operator)).toEqual({ status: 'failed', reason: 'off:web' });
    expect(sent).toHaveLength(1);
    expect(fakePushes(t.app)).toEqual([]);
  });

  it('removes a dead token, and keeps a token its provider refused', async () => {
    await servicesOn(t, 'test-fcm', 'test-apns');
    await register(tablet, { kind: 'fcm', token: 'dead-android' });
    await register(tablet, { kind: 'apns', token: 'fail-iphone' });
    await register(tablet, { kind: 'fcm', token: 'throw-android' });
    const row = await push(device);
    expect(row?.status).toBe('failed');
    expect(row?.reason).toBe('dead_token; quota_exceeded; Refused for [email]');
    expect(await tokenValues()).toEqual(['fail-iphone', 'throw-android']);

    await register(tablet, { kind: 'fcm', token: 'android-2' });
    expect(await push(device)).toEqual({
      status: 'sent',
      reason: 'quota_exceeded; Refused for [email]',
    });
  });

  it('fails a recipient with no token', async () => {
    expect(await push(member)).toEqual({ status: 'failed', reason: 'no_push_token' });
  });

  it('keeps pushes in memory in tests while no push service is on', async () => {
    const fcm = await register(mia, { kind: 'fcm', token: 'android-1' });
    const web = await register(mia, { kind: 'web', subscription: subscription('mia') });
    expect(await push(member)).toEqual({ status: 'sent', reason: null });
    const [kept] = fakePushes(t.app);
    expect(kept).toMatchObject({
      to: member,
      title: 'Your note Plan is ready',
      body: 'Open it.',
      link: '/notes',
      tokens: [
        { id: fcm, kind: 'fcm' },
        { id: web, kind: 'web' },
      ],
    });
    // Fake push names tokens, never their values.
    expect(JSON.stringify(kept)).not.toContain('android-1');
    expect(sent).toEqual([]);
  });

  it('fails the row in production while no push service is on', async () => {
    await register(mia, { kind: 'fcm', token: 'android-1' });
    const app = Object.create(t.app, {
      env: { value: { ...t.app.env, APE_ENV: 'production' } },
    }) as App;
    const ctx = { ...t.app.ctx(), app };
    const warn = vi.spyOn(ctx.log, 'warn');
    const outcome = await sendPush(ctx, {
      notificationId: 'n-1',
      to: member,
      title: 'T',
      body: 'B',
    });
    expect(outcome).toEqual({ status: 'failed', reason: 'no_push_service' });
    expect(warn).toHaveBeenCalledWith({ push: { notificationId: 'n-1' } }, expect.any(String));
    expect(fakePushes(app)).toEqual([]);
    expect(fakePushes(t.app)).toEqual([]);
  });
});

describe('fake push in development', () => {
  let t: TestApp;
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ape-push-'));
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    t = await pushApp({ ...services, APE_ENV: 'development' });
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await closeAuth(t.app);
    await t?.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('writes to .ape/push, read at /dev/push', async () => {
    const empty = await t.server.inject({ method: 'GET', url: '/dev/push' });
    expect(empty.body).toContain('None yet.');
    // In development the test header is refused, so the member registers the token in code.
    const signedIn = t.app.ctx({
      actor: { kind: 'member', id: MINIMAL.member.id, accountIds: [MINIMAL.account.id] },
    });
    await registerToken(signedIn, { kind: 'apns', token: 'iphone-1' });
    await notify(t.app.ctx(), 'test.note_ready', member, { title: '<b>Plan</b>' });
    await drainJobs(t.app);

    const files = await readdir(join(dir, '.ape', 'push'));
    expect(files).toHaveLength(1);
    const written = JSON.parse(await readFile(join(dir, '.ape', 'push', files[0] ?? ''), 'utf8'));
    expect(written).toMatchObject({ to: member, tokens: [{ kind: 'apns' }] });
    expect(JSON.stringify(written)).not.toContain('iphone-1');

    const page = await t.server.inject({ method: 'GET', url: '/dev/push' });
    expect(page.body).toContain('&#60;b&#62;Plan&#60;/b&#62;');
    expect(page.body).toContain('(apns)');
  });
});
