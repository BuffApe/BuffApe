// Sign in (and up) with Apple and Google, with both providers faked: the Owner's switches in
// Admin › Services (Google only beside Apple), their tests, the web's redirect and the phone's
// one-time code, and Apple's form-posted callback. Nothing reaches Apple or Google.
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, verify } from 'node:crypto';
import { runSeeds } from '@buffcore/db';
import { type Ctx, fakeHttp, type HttpRequest } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import audit from '../audit/manifest.ts';
import ops from '../ops/manifest.ts';
import { closeAuth } from './auth.ts';
import identity from './manifest.ts';
import { appleClientSecret } from './providers.ts';
import { MINIMAL } from './seeds.ts';
import { onSignup, type Signup } from './signup-points.ts';
import { jar } from './testing.ts';

const API = 'http://localhost:4300';
const WEB = 'http://localhost:4302';
const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
/** A made-up Apple key: generated here, never a real one. */
const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const APPLE = {
  servicesId: 'test.example.signin',
  teamId: 'TEAM000000',
  keyId: 'KEY0000000',
  privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
};
const GOOGLE = { clientId: 'made-up-client.apps.example.test', clientSecret: 'made-up-secret' };

/** An ID token as a provider's token endpoint returns it (read, not checked: it came over TLS). */
const idToken = (claims: object) =>
  ['{"alg":"RS256"}', JSON.stringify(claims), 'sig']
    .map((part, i) => (i < 2 ? Buffer.from(part).toString('base64url') : part))
    .join('.');

/** Who each made-up code signs in. */
const PEOPLE: Record<string, object> = {
  'code-kai': {
    sub: 'google-kai',
    email: 'kai.moreno@example.test',
    email_verified: true,
    name: 'Kai Moreno',
  },
  'code-member': {
    sub: 'google-member',
    email: MINIMAL.member.email,
    email_verified: true,
    name: 'M',
  },
  'code-owner-google': {
    sub: 'google-owner',
    email: MINIMAL.owner.email,
    email_verified: true,
    name: 'Owner',
  },
  'code-owner-apple': { sub: 'apple-owner', email: MINIMAL.owner.email, email_verified: 'true' },
  'code-apple': {
    sub: 'apple-ana',
    email: 'ana@privaterelay.example.test',
    email_verified: 'true',
  },
};

/** A token endpoint: a test's made-up code is `invalid_grant` once the client is accepted. */
const tokenEndpoint = (clientId: string) => (req: HttpRequest) => {
  const form = new URLSearchParams(String(req.body));
  if (form.get('client_id') !== clientId) return { status: 401, body: { error: 'invalid_client' } };
  const person = PEOPLE[form.get('code') ?? ''];
  return person
    ? { body: { access_token: 'made-up-access', id_token: idToken(person) } }
    : { status: 400, body: { error: 'invalid_grant' } };
};
const http = fakeHttp({
  'POST https://appleid.apple.com/auth/token': tokenEndpoint(APPLE.servicesId),
  'POST https://oauth2.googleapis.com/token': tokenEndpoint(GOOGLE.clientId),
});

describe('sign in with Apple and Google', () => {
  let t: TestApp;
  const observeSignup = vi
    .fn<(ctx: Ctx, signup: Signup) => Promise<void>>()
    .mockResolvedValue(undefined);

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identity,
        audit,
        ops,
        {
          key: 'signupobserver',
          description: 'Observe sign-up request context.',
          contributes: [onSignup.add(observeSignup)],
        },
      ],
      http,
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  const admin = (method: 'POST' | 'PATCH', url: string, body?: object) =>
    t.server.inject({
      method,
      url: `/v1/admin/services/${url}`,
      headers: owner,
      ...(body ? { body } : {}),
    });
  const options = async () => (await t.server.inject({ url: '/v1/sign-in/options' })).json();
  const start = (provider: string, to: string, cookies = jar()) =>
    t.server.inject({
      url: `/v1/sign-in/${provider}/start?to=${encodeURIComponent(to)}`,
      headers: { cookie: cookies.header() },
    });
  /** Start, then come back from the provider with `code`: the callback's answer and the jar. */
  async function signIn(provider: string, code: string, to = WEB, requestId?: string) {
    const cookies = jar();
    const started = await start(provider, to);
    expect(started.statusCode).toBe(302);
    cookies.take(started.headers['set-cookie']);
    const state = new URL(String(started.headers.location)).searchParams.get('state') ?? '';
    const back = await t.server.inject({
      url: `/v1/auth/callback/${provider}?code=${code}&state=${state}`,
      headers: { cookie: cookies.header(), ...(requestId ? { 'x-request-id': requestId } : {}) },
    });
    cookies.take(back.headers['set-cookie']);
    return { back, cookies, location: String(back.headers.location) };
  }
  const me = (headers: Record<string, string>) => t.server.inject({ url: '/v1/me', headers });

  it('turns Google on only beside Apple, and keeps Apple on while Google is', async () => {
    expect((await admin('PATCH', 'apple', { fields: APPLE })).statusCode).toBe(200);
    expect((await admin('PATCH', 'google', { fields: GOOGLE })).statusCode).toBe(200);
    const early = await admin('POST', 'google/on');
    expect(early.statusCode).toBe(409);
    expect(early.json()).toMatchObject({ code: 'service_needs', details: { service: 'apple' } });
    expect((await options()).providers).toEqual([]);

    expect((await admin('POST', 'apple/on')).statusCode).toBe(200);
    const google = await admin('POST', 'google/on');
    expect(google.json()).toMatchObject({
      key: 'google',
      channel: 'sign-in',
      on: true,
      needs: 'apple',
    });
    expect(await options()).toEqual({
      providers: ['apple', 'google'],
      outside: [],
      botCheck: null,
      leakedPasswords: 'refuse',
    });

    const appleOff = await admin('POST', 'apple/off');
    expect(appleOff.statusCode).toBe(409);
    expect(appleOff.json()).toMatchObject({
      code: 'service_needed',
      details: { service: 'google' },
    });
  });

  it('tests each provider’s settings without signing anyone in', async () => {
    expect((await admin('POST', 'apple/test')).json().lastTest).toMatchObject({ ok: true });
    expect((await admin('POST', 'google/test')).json().lastTest).toMatchObject({ ok: true });
    await admin('PATCH', 'google', { fields: { clientId: 'someone-else' } });
    expect((await admin('POST', 'google/test')).json().lastTest).toEqual({
      at: expect.any(String),
      ok: false,
      reason: 'The provider refused these settings (invalid_client)',
    });
    await admin('PATCH', 'google', { fields: { clientId: GOOGLE.clientId } });
  });

  it('signs Apple’s client secret with the team’s key', () => {
    const [header, claims, signature] = appleClientSecret(APPLE).split('.');
    const read = (part = '') => JSON.parse(Buffer.from(part, 'base64url').toString());
    expect(read(header)).toEqual({ alg: 'ES256', kid: APPLE.keyId });
    expect(read(claims)).toMatchObject({
      iss: APPLE.teamId,
      sub: APPLE.servicesId,
      aud: 'https://appleid.apple.com',
    });
    const key = createPublicKey(privateKey);
    const data = Buffer.from(`${header}.${claims}`);
    const sig = Buffer.from(signature ?? '', 'base64url');
    expect(verify('sha256', data, { key, dsaEncoding: 'ieee-p1363' }, sig)).toBe(true);
  });

  it('signs a new person up on the web, with their own account, and the same person in again', async () => {
    const started = await start('google', WEB);
    const google = new URL(String(started.headers.location));
    expect(google.origin + google.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(google.searchParams.get('client_id')).toBe(GOOGLE.clientId);
    expect(google.searchParams.get('redirect_uri')).toBe(`${API}/v1/auth/callback/google`);
    expect(String(started.headers['set-cookie'])).toMatch(/state=.*SameSite=Lax/i);

    const first = await signIn('google', 'code-kai', WEB, 'review-oauth-req');
    expect(first.location).toBe(WEB);
    const kai = (await me({ cookie: first.cookies.header() })).json();
    expect(kai.user).toMatchObject({
      email: 'kai.moreno@example.test',
      name: 'Kai Moreno',
      emailVerified: true,
    });
    expect(kai.accounts).toEqual([expect.objectContaining({ role: 'owner', isPrimary: true })]);
    expect(observeSignup).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'review-oauth-req', actor: null }),
      expect.objectContaining({ userId: kai.user.id }),
    );

    const again = await signIn('google', 'code-kai');
    const same = (await me({ cookie: again.cookies.header() })).json();
    expect(same.user.id).toBe(kai.user.id);
    expect(same.accounts).toEqual(kai.accounts);
  });

  it('signs an existing member in with Google, linked to them, with no new account', async () => {
    const { cookies } = await signIn('google', 'code-member');
    const member = (await me({ cookie: cookies.header() })).json();
    expect(member.user.id).toBe(MINIMAL.member.id);
    expect(member.accounts).toHaveLength(1);
  });

  describe('on a phone, the one-time code is bound to the app that started (PKCE)', () => {
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const back = `test://?challenge=${challenge}`;
    /** A phone's sign-in, come back with its code. */
    const comeBack = async () => {
      const { location } = await signIn('google', 'code-kai', back);
      const code = new URL(location).searchParams.get('signin') ?? '';
      expect(location).toBe(`${back}&signin=${code}`);
      return code;
    };
    const finish = (body: object) =>
      t.server.inject({ method: 'POST', url: '/v1/sign-in/finish', body });

    it('trades the code with the right verifier, once', async () => {
      const code = await comeBack();
      const { token } = (await finish({ code, verifier })).json();
      expect((await me({ authorization: `Bearer ${token}` })).json().user.email).toBe(
        'kai.moreno@example.test',
      );
      expect((await finish({ code, verifier })).json()).toMatchObject({
        code: 'sign_in_code_invalid',
      });
    });

    it('refuses a wrong or missing verifier, and the code is spent', async () => {
      for (const wrong of [{ verifier: randomBytes(32).toString('base64url') }, {}]) {
        const code = await comeBack();
        const refused = await finish({ code, ...wrong });
        expect(refused.statusCode).toBe(400);
        expect(refused.json()).toMatchObject({ code: 'sign_in_code_invalid' });
        expect((await finish({ code, verifier })).json()).toMatchObject({
          code: 'sign_in_code_invalid',
        });
      }
    });

    it('refuses a phone’s start without a challenge; the web needs none', async () => {
      for (const to of ['test://', 'test://?challenge=too-short']) {
        const res = await start('google', to);
        expect(res.statusCode).toBe(400);
        expect(res.json().message).toBe("A phone's sign-in needs a challenge.");
      }
      expect((await start('google', WEB)).statusCode).toBe(302);
    });
  });

  it('takes Apple’s form-posted callback, with the name Apple sends only the first time', async () => {
    const cookies = jar();
    const started = await start('apple', WEB);
    cookies.take(started.headers['set-cookie']);
    const state = new URL(String(started.headers.location)).searchParams.get('state') ?? '';
    const user = JSON.stringify({ name: { firstName: 'Ana', lastName: 'Rivera' } });
    const posted = await t.server.inject({
      method: 'POST',
      url: '/v1/auth/callback/apple',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: 'https://appleid.apple.com',
      },
      payload: new URLSearchParams({ code: 'code-apple', state, user }).toString(),
    });
    expect(posted.statusCode).toBe(302);
    const again = new URL(String(posted.headers.location));
    const back = await t.server.inject({
      url: again.pathname + again.search,
      headers: { cookie: cookies.header() },
    });
    expect(back.headers.location).toBe(WEB);
    cookies.take(back.headers['set-cookie']);
    expect((await me({ cookie: cookies.header() })).json().user).toMatchObject({
      name: 'Ana Rivera',
      email: 'ana@privaterelay.example.test',
    });
  });

  it('never signs staff in with Apple or Google, so two-step sign-in is never skipped', async () => {
    const em = t.app.orm.em.fork();
    await em.execute(
      'update users set two_factor_enabled = true, email_verified = true where id = ?',
      [MINIMAL.owner.id],
    );
    for (const [provider, code] of [
      ['google', 'code-owner-google'],
      ['apple', 'code-owner-apple'],
    ] as const) {
      const { location, cookies } = await signIn(provider, code);
      expect(location).toContain('error=');
      expect((await me({ cookie: cookies.header() })).statusCode).toBe(401);
    }
    const rows = await em.execute<{ provider_id: string }[]>(
      'select provider_id from auth_accounts where user_id = ?',
      [MINIMAL.owner.id],
    );
    expect(rows.map((r) => r.provider_id)).toEqual(['credential']);
  });

  it('sends a provider that is off, or a sign-in that fails, back with why', async () => {
    const wrong = await signIn('google', 'not-a-code');
    expect(new URL(wrong.location).searchParams.get('error')).toBeTruthy();
    expect(new URL(wrong.location).origin).toBe(WEB);

    expect((await admin('POST', 'google/off')).statusCode).toBe(200);
    const off = await start('google', WEB);
    expect(off.headers.location).toBe(`${WEB}/?error=unavailable`);
    expect((await options()).providers).toEqual(['apple']);
  });

  it('comes back only to the web app or the app’s own link', async () => {
    for (const to of ['https://elsewhere.example.test', 'javascript:alert(1)', '']) {
      expect((await start('apple', to)).statusCode).toBe(400);
    }
    expect((await start('github', WEB)).statusCode).toBe(400);
  });
});
