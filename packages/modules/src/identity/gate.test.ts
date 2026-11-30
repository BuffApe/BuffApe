// E2's gate, as far as it goes without a person at a browser: someone signs up with email, confirms
// the address, signs in, recovers the account with a reset, signs in again, and appears in the
// Owner's People. (Apple and Google: providers.test.ts.)
import { runSeeds } from '@buffcore/db';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from './auth.ts';
import identity from './manifest.ts';
import { MINIMAL } from './seeds.ts';
import { jar } from './testing.ts';

const EMAIL = 'kai.moreno@example.test';
const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });

describe('E2: a new person signs up, signs in, recovers the account, and shows in People', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit] });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  const post = (url: string, payload: object, headers: Record<string, string> = {}) =>
    t.server.inject({
      method: 'POST',
      url,
      payload,
      headers: { origin: 'http://localhost:4302', ...headers },
    });
  /** The code in the newest email of this kind to the address, once it has gone out. */
  const codeIn = (template: string) =>
    vi.waitFor(
      () => {
        const mail = t.app.outbox.findLast((m) => m.to === EMAIL && m.template === template);
        const code = mail?.text.match(/\b\d{6}\b/)?.[0];
        if (!code) throw new Error(`no ${template} yet`);
        return code;
      },
      { timeout: 10_000 },
    );
  const signIn = async (password: string) => {
    const cookies = jar();
    const res = await post('/v1/auth/sign-in/email', { email: EMAIL, password });
    cookies.take(res.headers['set-cookie']);
    return { res, cookies };
  };

  it('holds the gate', async () => {
    const signedUp = await post('/v1/sign-up', {
      name: 'Kai Moreno',
      email: EMAIL,
      password: 'river-lantern-42',
    });
    expect(signedUp.json()).toEqual({ ok: true, next: 'verify-email' });
    const otp = await codeIn('emails.signInCode');
    expect((await post('/v1/auth/email-otp/verify-email', { email: EMAIL, otp })).statusCode).toBe(
      200,
    );

    const first = await signIn('river-lantern-42');
    expect(first.res.statusCode).toBe(200);
    const me = (
      await t.server.inject({ url: '/v1/me', headers: { cookie: first.cookies.header() } })
    ).json();
    expect(me.accounts).toEqual([expect.objectContaining({ role: 'owner', isPrimary: true })]);

    // Recovery: a reset code, a new password; the old one stops working.
    await post('/v1/auth/email-otp/request-password-reset', { email: EMAIL });
    const reset = await codeIn('emails.passwordResetCode');
    const changed = await post('/v1/auth/email-otp/reset-password', {
      email: EMAIL,
      otp: reset,
      password: 'harbor-violet-8x',
    });
    expect(changed.statusCode).toBe(200);
    expect((await signIn('river-lantern-42')).res.statusCode).toBe(401);
    expect((await signIn('harbor-violet-8x')).res.statusCode).toBe(200);

    // The Owner finds the new account in People by the person's email.
    const people = await t.server.inject({
      url: '/v1/admin/accounts?q=kai.moreno',
      headers: owner,
    });
    expect(people.json().items).toEqual([
      expect.objectContaining({ id: me.accounts[0].id, memberCount: 1 }),
    ]);
  });
});
