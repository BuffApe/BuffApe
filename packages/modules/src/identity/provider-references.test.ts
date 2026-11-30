import { generateKeyPairSync, verify } from 'node:crypto';
import { runSeeds } from '@buffcore/db';
import { fakeHttp, type ResolveSecret } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import audit from '../audit/manifest.ts';
import ops from '../ops/manifest.ts';
import { closeAuth } from './auth.ts';
import identity from './manifest.ts';
import { MINIMAL } from './seeds.ts';
import { jar } from './testing.ts';

const keyPair = () => generateKeyPairSync('ec', { namedCurve: 'P-256' });
const keys = [keyPair(), keyPair()] as const;
const pem = (index: 0 | 1) =>
  keys[index].privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const GOOGLE = { clientId: 'client.apps.example.test', clientSecret: { ref: 'signin/google' } };
const APPLE = {
  servicesId: 'test.example',
  teamId: 'TEAM',
  keyId: 'KEY',
  privateKey: { ref: 'signin/apple' },
};
const WEB = 'http://localhost:4302';
const sentinel = 'arbitraryMarigoldValueNobodyRedacts';
const token = () =>
  [
    '{"alg":"RS256"}',
    JSON.stringify({
      sub: 'vault-member',
      email: 'vault@example.test',
      email_verified: true,
      name: 'Test',
    }),
    'sig',
  ]
    .map((s, i) => (i < 2 ? Buffer.from(s).toString('base64url') : s))
    .join('.');

describe('sign-in credentials resolve only for the selected action', () => {
  let t: TestApp;
  let apple: string | null = pem(0);
  let google: string | null = 'first-google';
  let hangApple = false;
  let hangGoogle = false;
  const resolver = vi.fn<ResolveSecret>(async (_ref, { purpose }) => {
    if (
      (purpose === 'apple.privateKey' && hangApple) ||
      (purpose === 'google.clientSecret' && hangGoogle)
    )
      return new Promise(() => {});
    return purpose === 'apple.privateKey' ? apple : google;
  });
  const forms: { provider: string; secret: string }[] = [];
  const reply = (provider: string) => (req: { body?: unknown }) => {
    const form = new URLSearchParams(String(req.body));
    forms.push({ provider, secret: form.get('client_secret') ?? '' });
    return { body: { access_token: 'access', id_token: token() } };
  };
  const http = fakeHttp({
    'POST https://appleid.apple.com/auth/token': reply('apple'),
    'POST https://oauth2.googleapis.com/token': reply('google'),
  });
  const admin = (method: 'POST' | 'PATCH', path: string, body?: object) =>
    t.server.inject({
      method,
      url: `/v1/admin/services/${path}`,
      headers: actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] }),
      ...(body ? { body } : {}),
    });
  const start = (provider: string) =>
    t.server.inject({ url: `/v1/sign-in/${provider}/start?to=${encodeURIComponent(WEB)}` });
  const signIn = async (provider: string, expectSuccess = true) => {
    const cookies = jar();
    const started = await start(provider);
    expect(started.statusCode).toBe(302);
    cookies.take(started.headers['set-cookie']);
    const state = new URL(String(started.headers.location)).searchParams.get('state');
    const response = await t.server.inject({
      url: `/v1/auth/callback/${provider}?code=code&state=${state}`,
      headers: { cookie: cookies.header() },
    });
    expect(response.statusCode).toBe(302);
    if (expectSuccess) expect(String(response.headers.location)).toBe(WEB);
    return response;
  };
  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit, ops], http });
    t.app.resolveSecret = resolver;
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    expect((await admin('PATCH', 'apple', { fields: APPLE })).statusCode).toBe(200);
    expect((await admin('POST', 'apple/on')).statusCode).toBe(200);
    expect((await admin('PATCH', 'google', { fields: GOOGLE })).statusCode).toBe(200);
    expect((await admin('POST', 'google/on')).statusCode).toBe(200);
    expect(resolver).not.toHaveBeenCalled();
  });
  afterAll(async () => {
    if (t) {
      await closeAuth(t.app);
      await t.close();
    }
  });

  it('uses rotated Google credentials on the next sign-in without a write or restart', async () => {
    await signIn('google');
    google = 'second-google';
    await signIn('google');
    expect(forms.filter((f) => f.provider === 'google').map((f) => f.secret)).toEqual([
      'first-google',
      'second-google',
    ]);
    expect(resolver).toHaveBeenCalledTimes(4);
    expect(resolver.mock.calls.every((call) => call[1].purpose === 'google.clientSecret')).toBe(
      true,
    );
  });
  it('signs Apple’s next sign-in with the rotated key', async () => {
    await signIn('apple');
    apple = pem(1);
    await signIn('apple');
    const jwt = forms.filter((f) => f.provider === 'apple').at(-1)?.secret ?? '';
    const [head, body, signature] = jwt.split('.') as [string, string, string];
    expect(
      verify(
        'sha256',
        Buffer.from(`${head}.${body}`),
        { key: keys[1].publicKey, dsaEncoding: 'ieee-p1363' },
        Buffer.from(signature, 'base64url'),
      ),
    ).toBe(true);
  });
  it('fails a refused credential plainly and never reuses the previous credential', async () => {
    const count = forms.length;
    google = null;
    const failed = await start('google');
    expect(String(failed.headers.location)).toBe(`${WEB}/?error=unavailable`);
    expect(forms).toHaveLength(count);
    google = 'second-google';
    const request = t.app.http.request;
    t.app.http.request = async () => {
      throw new Error(sentinel);
    };
    const rejected = await signIn('google', false);
    expect(String(rejected.headers.location)).toContain('error=');
    expect(JSON.stringify(rejected.headers)).not.toContain(sentinel);
    t.app.http.request = request;
  });
  it.each(['apple', 'google'])(
    'times out only the selected %s sign-in; other options and requests keep working',
    async (provider) => {
      hangApple = true;
      hangGoogle = true;
      const count = forms.length;
      expect((await t.server.inject({ url: '/v1/sign-in/options' })).json().providers).toEqual([
        'apple',
        'google',
      ]);
      resolver.mockClear();
      const response = await start(provider);
      expect(String(response.headers.location)).toBe(`${WEB}/?error=unavailable`);
      expect(resolver).toHaveBeenCalledTimes(1);
      expect(resolver.mock.calls[0]?.[1].purpose).toBe(
        provider === 'apple' ? 'apple.privateKey' : 'google.clientSecret',
      );
      hangGoogle = false;
      expect((await start('google')).statusCode).toBe(302);
      expect(forms).toHaveLength(count);
      expect((await t.server.inject({ url: '/v1/sign-in/options' })).statusCode).toBe(200);
      expect((await t.server.inject({ url: '/v1/me' })).statusCode).toBe(401);
      hangApple = false;
    },
  );
  it.each(['apple', 'google'])(
    'a stalled %s callback makes no token exchange and leaves other sign-ins working',
    async (provider) => {
      const cookies = jar();
      const started = await start(provider);
      expect(started.statusCode).toBe(302);
      cookies.take(started.headers['set-cookie']);
      const state = new URL(String(started.headers.location)).searchParams.get('state');
      const count = forms.length;
      resolver.mockClear();
      hangApple = provider === 'apple';
      hangGoogle = provider === 'google';
      try {
        const response = await t.server.inject({
          url: `/v1/auth/callback/${provider}?code=code&state=${state}`,
          headers: { cookie: cookies.header() },
        });
        expect(response.statusCode).toBe(302);
        expect(String(response.headers.location)).toContain('error=');
        expect(forms).toHaveLength(count);
        expect(resolver).toHaveBeenCalledTimes(1);
        const context = resolver.mock.calls[0]?.[1];
        expect(context?.purpose).toBe(
          provider === 'apple' ? 'apple.privateKey' : 'google.clientSecret',
        );
        expect(context?.signal.aborted).toBe(true);
        await signIn(provider === 'apple' ? 'google' : 'apple');
        expect(forms).toHaveLength(count + 1);
        expect(forms.at(-1)?.provider).toBe(provider === 'apple' ? 'google' : 'apple');
      } finally {
        hangApple = false;
        hangGoogle = false;
      }
    },
  );
});
