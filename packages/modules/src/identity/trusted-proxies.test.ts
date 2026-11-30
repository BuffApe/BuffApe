import { Socket } from 'node:net';
import { runSeeds } from '@buffcore/db';
import { defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import audit from '../audit/manifest.ts';
import { realtimeModule } from '../realtime/manifest.ts';
import { closeAuth, getAuth } from './auth.ts';
import { SIGN_IN_TRIES } from './limits.ts';
import identity from './manifest.ts';
import { MINIMAL } from './seeds.ts';

describe('client addresses through the named proxy at sign-in and socket upgrade', () => {
  let t: TestApp;
  let upgradeIp: string | undefined;
  const path = '/v1/proxy/live';
  const observe = defineModule({
    key: 'proxy-test',
    description: 'Observe the realtime upgrade address.',
    plugin: async (server) => {
      server.addHook('onRequest', async (request) => {
        if (request.url === path) upgradeIp = request.ip;
      });
    },
  });
  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identity,
        audit,
        observe,
        realtimeModule({ path, messages: [], ticketSeconds: 60 }),
      ],
      product: { trustedProxies: ['192.0.2.50/32'], features: ['realtime'] },
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    if (t) await closeAuth(t.app);
    await t?.close();
  });

  const signIn = (
    client: string,
    email: string,
    remoteAddress = '192.0.2.50',
    password = 'wrong-guess-1',
  ) =>
    t.server.inject({
      method: 'POST',
      url: '/v1/auth/sign-in/email',
      remoteAddress,
      headers: { origin: 'http://localhost:4301', 'x-forwarded-for': client },
      payload: { email, password },
    });

  it('limits one client while a second behind the same proxy still signs in', async () => {
    const flood = [];
    for (let i = 0; i < SIGN_IN_TRIES; i++)
      flood.push((await signIn(`1.2.3.${i}, 203.0.113.7`, `nobody-${i}@example.test`)).statusCode);
    expect(flood).toEqual(Array(SIGN_IN_TRIES).fill(401));
    expect((await signIn('5.6.7.8, 203.0.113.7', 'last@example.test')).statusCode).toBe(429);
    expect(
      (await signIn('203.0.113.8', MINIMAL.member.email, '192.0.2.50', MINIMAL.member.password))
        .statusCode,
    ).toBe(200);
  });

  it.each([
    ['192.0.2.50', '1.2.3.4, 203.0.113.9', '203.0.113.9'],
    ['192.0.2.51', '1.2.3.4', '192.0.2.51'],
  ])(
    'uses the resolved session address and better-auth rate-limit key from %s',
    async (peer, forwarded, expected) => {
      const context = await getAuth(t.app).$context;
      const originalLimit = context.rateLimit;
      // Better-auth's own limiter is off in tests; enable its real Redis storage for this check.
      context.rateLimit = { ...originalLimit, enabled: true, storage: 'secondary-storage' };
      try {
        const res = await signIn(forwarded, MINIMAL.member.email, peer, MINIMAL.member.password);
        expect(res.statusCode).toBe(200);
        const rows = await t.app.orm.em
          .fork()
          .execute<{ ip_address: string }[]>(
            'select ip_address from auth_sessions where user_id = ? order by created_at desc limit 1',
            [MINIMAL.member.id],
          );
        expect(rows[0]?.ip_address).toBe(expected);
        const prefix = `${t.app.keyPrefix}auth:`;
        expect(await t.app.redis.get(`${prefix}${expected}|/sign-in/email`)).toBe('1');
        expect(await t.app.redis.get(`${prefix}1.2.3.4|/sign-in/email`)).toBeNull();
      } finally {
        context.rateLimit = originalLimit;
      }
    },
  );

  it.each([
    ['192.0.2.50', '1.2.3.4, 203.0.113.11', '203.0.113.11'],
    ['192.0.2.51', '1.2.3.4, 203.0.113.11', '192.0.2.51'],
  ])(
    'resolves the same address for a realtime upgrade from %s',
    async (peer, forwarded, expected) => {
      let closed: Promise<void> | undefined;
      const peerSocket = new Socket();
      Object.defineProperty(peerSocket, 'remoteAddress', { value: peer });
      await t.server.injectWS(
        path,
        {
          headers: { 'x-forwarded-for': forwarded },
          socket: peerSocket,
        },
        {
          onInit: (socket) => {
            closed = new Promise((resolve) => socket.once('close', () => resolve()));
          },
        },
      );
      // A real websocket upgrade succeeds, then its missing session ticket closes the socket.
      await closed;
      peerSocket.destroy();
      expect(upgradeIp).toBe(expected);
    },
  );
});
