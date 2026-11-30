import { generateKeyPairSync, verify } from 'node:crypto';
import { createServer, type Http2Server } from 'node:http2';
import type { AddressInfo } from 'node:net';
import { fakeHttp, type ResolveSecret } from '@buffcore/server';
import type { TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { OpsService } from '../ops/entities.ts';
import { runTest, setFields, turnOff, turnOn } from '../ops/services-admin.ts';
import { owner } from '../testing.ts';
import { fakePushes } from './fake.ts';
import { apnsProvider, closeApns } from './providers/apns.ts';
import { FCM_TOKEN_URL, fcm, fcmSendUrl, forgetFcmTokens } from './providers/fcm.ts';
import { vapidKeys, webPush } from './providers/web-push.ts';
import { pushSetup, sendPush } from './send.ts';
import { pushApp } from './testing.ts';
import { registerToken } from './tokens.ts';

const to = { kind: 'operator', id: MINIMAL.owner.id } as const;
const SENTINEL = 'arbitraryMarigoldValueNobodyRedacts';
const privatePem = () => generateKeyPairSync('ec', { namedCurve: 'P-256' });
const keys = [privatePem(), privatePem()] as const;
const pem = (index: 0 | 1) =>
  keys[index].privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const account = (name: string) =>
  JSON.stringify({
    client_email: `${name}@example.test`,
    private_key: generateKeyPairSync('rsa', { modulusLength: 2048 })
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString(),
  });

describe('push actions resolve the current reference before consulting token caches', () => {
  let t: TestApp;
  let server: Http2Server;
  let current: string | null = null;
  let tokenNumber = 0;
  let apnsRefusal = false;
  const authorizations: string[] = [];
  const resolver = vi.fn<ResolveSecret>(async () => current);
  const http = fakeHttp({
    [`POST ${FCM_TOKEN_URL}`]: () => ({
      body: { access_token: `access-${++tokenNumber}`, expires_in: 3600 },
    }),
    [`POST ${fcmSendUrl('project')}`]: { body: { name: 'sent' } },
  });
  const ctx = () => t.app.ctx({ actor: owner });
  const send = () => sendPush(ctx(), { notificationId: 'test', to, title: 'Test', body: 'Test' });
  const clearTokens = () => t.app.orm.em.fork().execute('delete from push_tokens');
  beforeAll(async () => {
    forgetFcmTokens();
    closeApns();
    server = createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        authorizations.push(String(req.headers.authorization));
        res.writeHead(apnsRefusal ? 403 : 200);
        res.end(apnsRefusal ? JSON.stringify({ reason: SENTINEL }) : '');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    t = await pushApp(undefined, {
      http,
      providers: [fcm, apnsProvider({ production: origin, sandbox: origin }), webPush],
    });
    t.app.resolveSecret = resolver;
  });
  afterAll(async () => {
    closeApns();
    forgetFcmTokens();
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    if (t) {
      await closeAuth(t.app);
      await t.close();
    }
  });

  it('FCM follows A then B with a warm token cache, resolving once per broadcast', async () => {
    await setFields(ctx(), 'fcm', {
      projectId: 'project',
      serviceAccount: { ref: 'push/account' },
    });
    await turnOn(ctx(), 'fcm');
    await registerToken(ctx(), { kind: 'fcm', token: 'first' });
    await registerToken(ctx(), { kind: 'fcm', token: 'second' });
    current = account('first');
    resolver.mockClear();
    expect(await send()).toEqual({ status: 'sent' });
    expect(resolver).toHaveBeenCalledTimes(1);
    expect(tokenNumber).toBe(1);
    current = account('second');
    expect(await send()).toEqual({ status: 'sent' });
    expect(resolver).toHaveBeenCalledTimes(2);
    expect(tokenNumber).toBe(2);
    expect(
      http.calls
        .filter((c) => c.url === fcmSendUrl('project'))
        .map((c) => c.headers?.authorization),
    ).toEqual(['Bearer access-1', 'Bearer access-1', 'Bearer access-2', 'Bearer access-2']);
    current = null;
    const count = http.calls.length;
    expect(await send()).toEqual({
      status: 'failed',
      reason: 'The secret for fcm.serviceAccount is unavailable.',
    });
    expect(http.calls).toHaveLength(count);
    expect(fakePushes(t.app)).toEqual([]);
    expect(resolver.mock.calls.every((call) => call[1].purpose === 'fcm.serviceAccount')).toBe(
      true,
    );
    await turnOff(ctx(), 'fcm');
    await clearTokens();
  });
  it('APNs replaces a warm signed token on rotation and stops on refusal', async () => {
    await setFields(ctx(), 'apns', {
      keyId: 'KEY',
      teamId: 'TEAM',
      bundleId: 'test.example',
      privateKey: { ref: 'push/apple' },
    });
    await turnOn(ctx(), 'apns');
    await registerToken(ctx(), { kind: 'apns', token: 'phone' });
    current = pem(0);
    expect(await send()).toEqual({ status: 'sent' });
    expect(await send()).toEqual({ status: 'sent' });
    expect(authorizations[0]).toBe(authorizations[1]);
    current = pem(1);
    expect(await send()).toEqual({ status: 'sent' });
    const jwt = authorizations[2]?.replace('bearer ', '') ?? '';
    const [head, body, signature] = jwt.split('.') as [string, string, string];
    expect(
      verify(
        'sha256',
        Buffer.from(`${head}.${body}`),
        { key: keys[1].publicKey, dsaEncoding: 'ieee-p1363' },
        Buffer.from(signature, 'base64url'),
      ),
    ).toBe(true);
    expect(authorizations[2]).not.toBe(authorizations[0]);
    current = null;
    expect(await send()).toEqual({
      status: 'failed',
      reason: 'The secret for apns.privateKey is unavailable.',
    });
    expect(authorizations).toHaveLength(3);
    current = pem(1);
    apnsRefusal = true;
    expect(await send()).toEqual({
      status: 'failed',
      reason: 'apns failed; its reason is withheld because apns.privateKey is held by the host.',
    });
    await turnOff(ctx(), 'apns');
    await clearTokens();
  });
  it('requires the public web key beside an external private key and never generates a replacement', async () => {
    await expect(
      setFields(ctx(), 'web', {
        subject: 'mailto:owner@example.test',
        privateKey: { ref: 'push/web' },
      }),
    ).rejects.toMatchObject({ code: 'service_incomplete', details: { missing: ['publicKey'] } });
    const pair = vapidKeys();
    current = pair.privateKey;
    resolver.mockClear();
    await setFields(ctx(), 'web', {
      subject: 'mailto:owner@example.test',
      publicKey: pair.publicKey,
      privateKey: { ref: 'push/web' },
    });
    await turnOn(ctx(), 'web');
    const setup = await pushSetup(ctx());
    expect(setup.webPushKey).toBe(pair.publicKey);
    expect(resolver).not.toHaveBeenCalled();
    expect((await runTest(ctx(), 'web')).lastTest?.ok).toBe(true);
    expect(resolver).toHaveBeenCalledTimes(1);
    const row = await t.app.orm.em.fork().findOneOrFail(OpsService, { key: 'web' });
    expect(JSON.parse(row.secrets ?? '')).toEqual({ privateKey: { ref: 'push/web' } });
    expect(row.fields.publicKey).toBe(pair.publicKey);
  });
  it.each(['rotation', 'revocation'])(
    'one broadcast shares its credential across two targets before the next action sees %s',
    async (change) => {
      await clearTokens();
      await setFields(ctx(), 'fcm', {
        projectId: 'project',
        serviceAccount: { ref: 'push/account' },
      });
      await turnOn(ctx(), 'fcm');
      await registerToken(ctx(), { kind: 'fcm', token: 'broadcast-first' });
      await registerToken(ctx(), { kind: 'fcm', token: 'broadcast-second' });
      const next = change === 'rotation' ? account('broadcast-second') : null;
      resolver
        .mockReset()
        .mockResolvedValueOnce(account('broadcast-first'))
        .mockResolvedValue(next);
      try {
        expect(await send()).toEqual({ status: 'sent' });
        expect(resolver).toHaveBeenCalledTimes(1);
        const calls = http.calls.filter((c) => c.url === fcmSendUrl('project'));
        expect(calls.slice(-2).map((c) => c.headers?.authorization)).toEqual([
          `Bearer access-${tokenNumber}`,
          `Bearer access-${tokenNumber}`,
        ]);
        const count = http.calls.length;
        const result = await send();
        expect(resolver).toHaveBeenCalledTimes(2);
        expect(result).toEqual(
          next === null
            ? {
                status: 'failed',
                reason: 'The secret for fcm.serviceAccount is unavailable.',
              }
            : { status: 'sent' },
        );
        if (next === null) expect(http.calls).toHaveLength(count);
        expect(fakePushes(t.app)).toEqual([]);
      } finally {
        resolver.mockReset().mockImplementation(async () => current);
        await turnOff(ctx(), 'fcm');
        await clearTokens();
      }
    },
  );
  it('resolves every provider before sending to any target in one broadcast', async () => {
    await clearTokens();
    await setFields(ctx(), 'fcm', {
      projectId: 'project',
      serviceAccount: { ref: 'push/account' },
    });
    await setFields(ctx(), 'apns', {
      keyId: 'KEY',
      teamId: 'TEAM',
      bundleId: 'test.example',
      privateKey: { ref: 'push/apple' },
    });
    await turnOn(ctx(), 'fcm');
    await turnOn(ctx(), 'apns');
    await registerToken(ctx(), { kind: 'fcm', token: 'broadcast-android' });
    await registerToken(ctx(), { kind: 'apns', token: 'broadcast-iphone' });
    const value = account('broadcast-good');
    resolver
      .mockReset()
      .mockImplementation(async (_ref, { purpose }) =>
        purpose === 'fcm.serviceAccount' ? value : null,
      );
    try {
      const count = http.calls.length;
      const appleCount = authorizations.length;
      expect(await send()).toEqual({
        status: 'failed',
        reason: 'The secret for apns.privateKey is unavailable.',
      });
      expect(http.calls).toHaveLength(count);
      expect(authorizations).toHaveLength(appleCount);
      expect(resolver.mock.calls.map((call) => call[1].purpose)).toEqual([
        'fcm.serviceAccount',
        'apns.privateKey',
      ]);
      expect(fakePushes(t.app)).toEqual([]);
    } finally {
      resolver.mockReset().mockImplementation(async () => current);
      await turnOff(ctx(), 'fcm');
      await turnOff(ctx(), 'apns');
      await clearTokens();
    }
  });
});
