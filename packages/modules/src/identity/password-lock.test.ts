// Five wrong passwords pause password sign-in for an address for 15 minutes, any address alike;
// a reset ends the pause at once and refuses a password found in leaks.
import { createHash } from 'node:crypto';
import { PASSWORD_LOCK_MINUTES, PASSWORD_TRIES } from '@buffcore/contracts/identity';
import { runSeeds } from '@buffcore/db';
import { fakeHttp } from '@buffcore/server';
import { createTestApp, type TestApp, testRedisKeys } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from './auth.ts';
import { PWNED_RANGE_URL } from './leaked-passwords.ts';
import identity from './manifest.ts';
import { passwordLockKey } from './password-lock.ts';
import { MINIMAL } from './seeds.ts';

const { member } = MINIMAL;
const NOBODY = 'nobody@example.test';
const LEAKED = 'leaked-password-456';
const hash = createHash('sha1').update(LEAKED).digest('hex').toUpperCase();
const http = fakeHttp({
  [`GET ${PWNED_RANGE_URL}${hash.slice(0, 5)}`]: { body: `${hash.slice(5)}:7\r\n` },
});

describe('password sign-in pauses after wrong passwords', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit], http });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  const post = (url: string, payload: object) =>
    t.server.inject({ method: 'POST', url, payload, headers: { origin: 'http://localhost:4302' } });
  const signIn = (email: string, password: string) =>
    post('/v1/auth/sign-in/email', { email, password });

  it('answers the fifth wrong try as paused, for an address with an account or without', async () => {
    for (const email of [member.email, NOBODY]) {
      for (let i = 1; i < PASSWORD_TRIES; i++) {
        expect((await signIn(email, `wrong-${i}-password`)).json().code).toBe(
          'INVALID_EMAIL_OR_PASSWORD',
        );
      }
      const fifth = await signIn(email, 'wrong-5-password');
      expect(fifth.statusCode).toBe(429);
      expect(fifth.json()).toMatchObject({
        code: 'PASSWORD_LOCKED',
        details: { minutes: PASSWORD_LOCK_MINUTES },
      });
      expect(fifth.headers['retry-after']).toBe(String(PASSWORD_LOCK_MINUTES * 60));
    }
    // The right password waits too.
    const right = await signIn(member.email, member.password);
    expect(right.statusCode).toBe(429);
    expect(right.json().code).toBe('PASSWORD_LOCKED');
    // Never the address in Redis: a hash of it.
    const keys = await testRedisKeys(t.app.redis, `${t.app.keyPrefix}password-*`);
    expect(keys.join()).not.toContain('@');
    expect(keys).toContain(passwordLockKey(t.app, 'lock', member.email));
  });

  it('lets a reset end the pause at once, refusing a password found in leaks', async () => {
    await post('/v1/auth/email-otp/request-password-reset', { email: member.email });
    const mail = await vi.waitFor(
      () => {
        const found = t.app.outbox.findLast(
          (m) => m.to === member.email && m.template === 'emails.passwordResetCode',
        );
        if (!found) throw new Error('no code yet');
        return found;
      },
      { timeout: 10_000 },
    );
    const otp = mail.text.match(/\b\d{6}\b/)?.[0] ?? '';
    const leaked = await post('/v1/auth/email-otp/reset-password', {
      email: member.email,
      otp,
      password: LEAKED,
    });
    expect(leaked.statusCode).toBe(400);
    expect(leaked.json().code).toBe('PASSWORD_LEAKED');

    const reset = await post('/v1/auth/email-otp/reset-password', {
      email: member.email,
      otp,
      password: 'a-brand-new-password',
    });
    expect(reset.statusCode).toBe(200);
    expect((await signIn(member.email, 'a-brand-new-password')).statusCode).toBe(200);
  });

  it('clears the count on a right password', async () => {
    const email = MINIMAL.owner.email;
    for (let i = 1; i < PASSWORD_TRIES; i++) await signIn(email, `wrong-${i}-password`);
    // The owner signs in with two steps: the password was right, and the count starts again.
    expect((await signIn(email, MINIMAL.owner.password)).statusCode).toBe(200);
    expect(await t.app.redis.exists(passwordLockKey(t.app, 'tries', email))).toBe(0);
    expect((await signIn(email, 'wrong-again-password')).json().code).toBe(
      'INVALID_EMAIL_OR_PASSWORD',
    );
  });
});
