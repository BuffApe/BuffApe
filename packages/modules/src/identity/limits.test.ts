import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from './auth.ts';
import { PASSKEY_PATHS, SIGN_IN_PATHS, SIGN_IN_TRIES } from './limits.ts';
import identity from './manifest.ts';

describe('sign-in, sign-up and password reset have a tighter limit per client', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit] });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  /** A request as Caddy passes it on: from 127.0.0.1, naming the client. */
  const post = (client: string, url: string, payload: object) =>
    t.server.inject({
      method: 'POST',
      url,
      payload,
      remoteAddress: '127.0.0.1',
      headers: { origin: 'http://localhost:4301', 'x-forwarded-for': client },
    });
  // A new address each time: wrong passwords for one address pause it (password-lock.ts).
  let tries = 0;
  const signIn = (client: string) =>
    post(client, '/v1/auth/sign-in/email', {
      email: `nobody-${tries++}@example.test`,
      password: 'wrong-guess-1',
    });

  it('refuses a flood from one client, while another client still signs in', async () => {
    const flood = [];
    for (let i = 0; i < SIGN_IN_TRIES; i++) flood.push((await signIn('198.51.100.30')).statusCode);
    expect(flood.every((status) => status === 401)).toBe(true);
    // Sign-up and a reset code count in the same bucket: the next tries are all refused.
    const after = await Promise.all([
      signIn('198.51.100.30'),
      post('198.51.100.30', '/v1/sign-up', {
        name: 'Someone',
        email: 'someone@example.test',
        password: 'a-long-enough-password',
      }),
      post('198.51.100.30', '/v1/auth/email-otp/request-password-reset', {
        email: 'a@example.test',
      }),
    ]);
    expect(after.map((r) => r.statusCode)).toEqual([429, 429, 429]);
    expect(after[0]?.json()).toMatchObject({ code: 'rate_limited' });
    expect(Number(after[0]?.headers['retry-after'])).toBeGreaterThan(0);
    // Another client behind the same proxy: still answered (a wrong password, not a refusal).
    expect((await signIn('203.0.113.30')).statusCode).toBe(401);
    // Reading the session is not a try.
    const session = await t.server.inject({
      url: '/v1/auth/get-session',
      remoteAddress: '127.0.0.1',
      headers: { 'x-forwarded-for': '198.51.100.30' },
    });
    expect(session.statusCode).toBe(200);
  });

  it('counts each passkey step in the same bucket, its GETs too', async () => {
    const client = '198.51.100.31';
    const get = (who: string, url: string) =>
      t.server.inject({ url, remoteAddress: '127.0.0.1', headers: { 'x-forwarded-for': who } });
    const steps = [
      () => get(client, '/v1/auth/passkey/generate-authenticate-options'),
      () => post(client, '/v1/auth/passkey/verify-authentication', { response: { id: 'x' } }),
      () => get(client, '/v1/auth/passkey/generate-register-options'),
      () => post(client, '/v1/auth/passkey/verify-registration', { response: {}, name: 'Key' }),
    ];
    const flood = [];
    for (let i = 0; i < SIGN_IN_TRIES; i++) flood.push((await steps[i % 4]?.())?.statusCode);
    expect(flood).not.toContain(429);
    const after = await Promise.all([...steps.map((step) => step()), signIn(client)]);
    expect(after.map((r) => r.statusCode)).toEqual([429, 429, 429, 429, 429]);
    // Another client still gets its options.
    const other = await get('203.0.113.31', '/v1/auth/passkey/generate-authenticate-options');
    expect(other.statusCode).toBe(200);
  });

  it('counts the paths that take a password, a code or an address, and no others', () => {
    for (const path of [
      '/v1/auth/sign-in/email',
      '/v1/auth/sign-in/email-otp',
      '/v1/auth/two-factor/verify-totp',
      '/v1/auth/two-factor/verify-backup-code',
      '/v1/auth/two-factor/send-otp',
      '/v1/auth/email-otp/send-verification-otp',
      '/v1/auth/email-otp/request-password-reset',
      '/v1/auth/email-otp/reset-password',
    ])
      expect(SIGN_IN_PATHS.test(path)).toBe(true);
    for (const path of ['/v1/auth/get-session', '/v1/auth/sign-out', '/v1/auth/two-factor/enable'])
      expect(SIGN_IN_PATHS.test(path)).toBe(false);
    for (const step of [
      'generate-authenticate-options',
      'verify-authentication',
      'generate-register-options?authenticatorAttachment=platform',
      'verify-registration',
    ])
      expect(PASSKEY_PATHS.test(`/v1/auth/passkey/${step}`), step).toBe(true);
    expect(PASSKEY_PATHS.test('/v1/auth/passkey/list-user-passkeys')).toBe(false);
  });
});
