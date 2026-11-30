import {
  createDecipheriv,
  createECDH,
  createPublicKey,
  hkdfSync,
  randomBytes,
  verify,
} from 'node:crypto';
import { runSeeds } from '@buffcore/db';
import { fakeHttp, type NotificationRecipient } from '@buffcore/server';
import { createTestApp, drainJobs, queuedJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeAuth } from '../../identity/auth.ts';
import { MINIMAL } from '../../identity/seeds.ts';
import { buffcoreModules } from '../../index.ts';
import { notify } from '../../notifications/notify.ts';
import { SEND_JOB } from '../../notifications/send.ts';
import { runTest, setFields, turnOff, turnOn } from '../../ops/services-admin.ts';
import { mia, olivia, product, testing } from '../testing.ts';
import { checkFields, vapidKeys } from './web-push.ts';

const b64 = (b: Buffer) => b.toString('base64url');
const from64 = (s: string) => Buffer.from(s, 'base64url');

/** A made-up browser: its subscription, and the keys it decrypts with. */
function browser(name: string) {
  const ecdh = createECDH('prime256v1');
  const publicKey = ecdh.generateKeys();
  const auth = randomBytes(16);
  const subscription = {
    endpoint: `https://push.example.test/${name}`,
    keys: { p256dh: b64(publicKey), auth: b64(auth) },
  };
  return { subscription, ecdh, publicKey, auth };
}

/** RFC 8291 from the browser's side: one aes128gcm record, decrypted with its keys. */
function decrypt(body: Buffer, b: ReturnType<typeof browser>): string {
  const salt = body.subarray(0, 16);
  expect(body.readUInt32BE(16)).toBe(4096);
  const idLength = body[20] ?? 0;
  const serverKey = body.subarray(21, 21 + idLength);
  const shared = b.ecdh.computeSecret(serverKey);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), b.publicKey, serverKey]);
  const ikm = Buffer.from(hkdfSync('sha256', shared, b.auth, keyInfo, 32));
  const derive = (info: string, n: number) =>
    Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from(`Content-Encoding: ${info}\0`), n));
  const sealed = body.subarray(21 + idLength);
  const decipher = createDecipheriv('aes-128-gcm', derive('aes128gcm', 16), derive('nonce', 12));
  decipher.setAuthTag(sealed.subarray(sealed.length - 16));
  const plain = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]);
  expect(plain.at(-1)).toBe(2);
  return plain.subarray(0, -1).toString('utf8');
}

/** The VAPID header's JWT, verified against its own public key, which must be the service's. */
function verifyVapid(header: string, publicKey: string) {
  const match = /^vapid t=([^,]+), k=(.+)$/.exec(header);
  expect(match?.[2]).toBe(publicKey);
  const [head = '', claims = '', signature = ''] = (match?.[1] ?? '').split('.');
  const point = from64(publicKey);
  const key = createPublicKey({
    format: 'jwk',
    key: { kty: 'EC', crv: 'P-256', x: b64(point.subarray(1, 33)), y: b64(point.subarray(33)) },
  });
  const signed = Buffer.from(`${head}.${claims}`);
  const ok = verify('sha256', signed, { key, dsaEncoding: 'ieee-p1363' }, from64(signature));
  expect(ok).toBe(true);
  expect(JSON.parse(from64(head).toString())).toEqual({ typ: 'JWT', alg: 'ES256' });
  return JSON.parse(from64(claims).toString()) as { aud: string; exp: number; sub: string };
}

const member: NotificationRecipient = { kind: 'member', id: MINIMAL.member.id };
const operator: NotificationRecipient = { kind: 'operator', id: MINIMAL.owner.id };

describe('web push', () => {
  let t: TestApp;
  /** What the push service answers each endpoint; 201 unless set. */
  const answers = new Map<string, number>();
  const http = fakeHttp(
    Object.fromEntries(
      ['mia', 'olivia', 'gone', 'expired', 'busy'].map((name) => {
        const url = `https://push.example.test/${name}`;
        return [`POST ${url}`, () => ({ status: answers.get(url) ?? 201 })];
      }),
    ),
  );
  const owner = () =>
    t.app.ctx({ actor: { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] } });
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const register = async (headers: Record<string, string>, b: ReturnType<typeof browser>) => {
    const payload = { kind: 'web', subscription: b.subscription };
    const res = await t.server.inject({ method: 'POST', url: '/v1/push/tokens', headers, payload });
    expect(res.statusCode).toBe(200);
  };
  const push = async (to: NotificationRecipient) => {
    await notify(t.app.ctx(), 'test.note_ready', to, { title: 'Plan' });
    await drainJobs(t.app);
    const [row] = await sql<{ status: string; reason: string | null }>(
      'select status, reason from notifications where recipient_id = ? order by created_at desc',
      [to.id],
    );
    return row;
  };
  const setup = async () =>
    (await t.server.inject({ method: 'GET', url: '/v1/push/setup', headers: mia })).json() as {
      kinds: string[];
      webPushKey: string | null;
      fake: boolean;
    };
  const webOn = async () => {
    const ctx = owner();
    await setFields(ctx, 'web', { subject: 'mailto:owner@example.test' });
    const row = await turnOn(ctx, 'web');
    await ctx.em.flush();
    return row;
  };

  beforeAll(async () => {
    const modules = buffcoreModules(product);
    t = await createTestApp({ modules: [...modules, testing], product, http });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(async () => {
    await sql('delete from notifications');
    await sql('delete from push_tokens');
    answers.clear();
    http.calls.length = 0;
  });

  it('makes its VAPID keys when first turned on, keeps them off and on, and serves the public one', async () => {
    expect((await setup()).webPushKey).toBeNull();
    const first = await webOn();
    const publicKey = first.fields.find((f) => f.key === 'publicKey')?.value;
    expect(publicKey).toMatch(/^[\w-]{87}$/);
    expect(first.fields.find((f) => f.key === 'privateKey')).toMatchObject({
      set: true,
      value: null,
    });
    expect(await setup()).toEqual({
      kinds: ['web'],
      firebase: null,
      webPushKey: publicKey,
      fake: false,
    });

    await turnOff(owner(), 'web');
    const again = await turnOn(owner(), 'web');
    expect(again.fields.find((f) => f.key === 'publicKey')?.value).toBe(publicKey);
    expect((await setup()).webPushKey).toBe(publicKey);
  });

  it("encrypts a message for the subscription and signs it with the service's VAPID key", async () => {
    const row = await webOn();
    const publicKey = row.fields.find((f) => f.key === 'publicKey')?.value ?? '';
    const b = browser('mia');
    await register(mia, b);
    await notify(t.app.ctx(), 'test.note_ready', member, { title: 'Plan' });
    const [job] = await queuedJobs(t.app, SEND_JOB);
    await drainJobs(t.app);

    expect(http.calls).toHaveLength(1);
    const call = http.calls[0];
    expect(call?.url).toBe(b.subscription.endpoint);
    // The send job's key as its topic (no dashes, at most 32 characters): sent again, it replaces it.
    const topic = job?.id.replaceAll('-', '');
    expect(call?.headers).toMatchObject({ 'content-encoding': 'aes128gcm', ttl: '86400', topic });
    const message = JSON.parse(decrypt(call?.body as Buffer, b));
    expect(message).toMatchObject({
      title: 'Your note Plan is ready',
      body: 'Open it.',
      link: '/notes',
    });
    expect(typeof message.id).toBe('string');

    const claims = verifyVapid(call?.headers?.authorization ?? '', publicKey);
    expect(claims.aud).toBe('https://push.example.test');
    expect(claims.sub).toBe('mailto:owner@example.test');
    const now = Date.now() / 1000;
    expect(claims.exp).toBeGreaterThan(now);
    expect(claims.exp).toBeLessThanOrEqual(now + 24 * 3600);
  });

  it("reaches an operator's browser (v0.6's paging)", async () => {
    await webOn();
    const b = browser('olivia');
    await register(olivia, b);
    expect(await push(operator)).toEqual({ status: 'sent', reason: null });
    expect(JSON.parse(decrypt(http.calls[0]?.body as Buffer, b)).title).toBe(
      'Your note Plan is ready',
    );
  });

  it('removes a subscription the push service says is gone (404, 410), and keeps a refused one', async () => {
    await webOn();
    answers.set('https://push.example.test/gone', 404);
    answers.set('https://push.example.test/expired', 410);
    answers.set('https://push.example.test/busy', 429);
    for (const name of ['gone', 'expired', 'busy']) await register(mia, browser(name));
    expect(await push(member)).toEqual({
      status: 'failed',
      reason: 'dead_token; The push service refused it (status 429)',
    });
    const left = await sql<{ value: string }>('select value from push_tokens');
    expect(left.map((r) => JSON.parse(r.value).endpoint)).toEqual([
      'https://push.example.test/busy',
    ]);
  });

  it("tests the keys, then sends a test to the Owner's own browsers", async () => {
    await webOn();
    const checked = await runTest(owner(), 'web');
    expect(checked.lastTest).toMatchObject({ ok: true });
    expect(http.calls).toEqual([]);

    const b = browser('olivia');
    await register(olivia, b);
    expect((await runTest(owner(), 'web')).lastTest).toMatchObject({ ok: true });
    expect(JSON.parse(decrypt(http.calls[0]?.body as Buffer, b)).title).toBe('A test from test');

    answers.set('https://push.example.test/olivia', 410);
    const failed = await runTest(owner(), 'web');
    expect(failed.lastTest).toMatchObject({ ok: false, reason: 'dead_token' });
  });

  it('refuses a contact that is not mailto: or https:, and keys that are not a pair', () => {
    const keys = vapidKeys();
    expect(() => checkFields({ ...keys, subject: 'https://example.test' })).not.toThrow();
    expect(() => checkFields({ ...keys, subject: 'owner@example.test' })).toThrow(/contact/);
    const other = vapidKeys();
    const mixed = { publicKey: keys.publicKey, privateKey: other.privateKey };
    expect(() => checkFields({ ...mixed, subject: 'mailto:owner@example.test' })).toThrow(/pair/);
    expect(() =>
      checkFields({ ...keys, privateKey: 'x', subject: 'mailto:a@example.test' }),
    ).toThrow(/pair/);
  });
});
