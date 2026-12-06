// Sign-up by emailed code, with no password (`signIn.methods` with `email-code`).
import type { SignInMethod } from '@buffcore/config';
import { runSeeds } from '@buffcore/db';
import { createTestApp, drainJobs, queuedJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth, getAuth } from './auth.ts';
import identity from './manifest.ts';
import { MINIMAL } from './seeds.ts';
import { CODE_SIGN_UP_JOB, runCodeSignUp } from './sign-up-code.ts';
import { answerOf, testMail } from './testing.ts';

const { member, owner } = MINIMAL;
const WAIT = { timeout: 10_000 };
const origin = { origin: 'http://localhost:4302' };

async function seeded(methods: SignInMethod[]): Promise<TestApp> {
  const t = await createTestApp({
    modules: [identity, audit, testMail],
    product: { signIn: { methods } },
  });
  await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  return t;
}

function client(t: () => TestApp) {
  const post = (url: string, payload: object) =>
    t().server.inject({ method: 'POST', url, payload, headers: origin });
  const codes = (to: string) =>
    t().app.outbox.filter((m) => m.to === to && m.template === 'emails.signInCode');
  /** The last code this address was sent, once its email went out. */
  async function codeFor(email: string, count: number): Promise<string> {
    await vi.waitFor(() => expect(codes(email)).toHaveLength(count), WAIT);
    return codes(email).at(-1)?.subject.slice(0, 6) ?? '';
  }
  const rows = (email: string) =>
    t()
      .app.orm.em.fork()
      .execute<{ email_verified: boolean; passwords: number; accounts: number }[]>(
        `select u.email_verified,
                (select count(*)::int from auth_accounts a where a.user_id = u.id) as passwords,
                (select count(*)::int from account_members m where m.user_id = u.id) as accounts
           from users u where u.email = ?`,
        [email],
      );
  return { post, codeFor, rows };
}

describe('sign-up by emailed code alone', () => {
  let t: TestApp;
  const c = client(() => t);
  beforeAll(async () => {
    t = await seeded(['email-code']);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('makes a member with no password; the code signs in and confirms the address', async () => {
    const email = 'nina@example.test';
    const res = await c.post('/v1/sign-up', { name: 'Nina', email });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, next: 'sign-in-code' });
    await drainJobs(t.app);
    expect(await c.rows(email)).toEqual([{ email_verified: false, passwords: 0, accounts: 1 }]);

    const code = await c.codeFor(email, 1);
    const wrong = await c.post('/v1/auth/sign-in/email-otp', {
      email,
      otp: code === '000000' ? '111111' : '000000',
    });
    expect(wrong.json().code).toBe('INVALID_OTP');
    const signedIn = await c.post('/v1/auth/sign-in/email-otp', { email, otp: code });
    expect(signedIn.statusCode).toBe(200);
    expect(signedIn.json().token).toEqual(expect.any(String));
    expect(await c.rows(email)).toEqual([{ email_verified: true, passwords: 0, accounts: 1 }]);
    // The code is spent.
    expect((await c.post('/v1/auth/sign-in/email-otp', { email, otp: code })).statusCode).toBe(400);
  });

  it('answers a known address as a new one, with the same work: one job, no lookup or insert', async () => {
    const before = await c.rows(member.email);
    const jobs = async () => (await queuedJobs(t.app, CODE_SIGN_UP_JOB)).length;
    const known = await c.post('/v1/sign-up', { name: 'Someone', email: member.email });
    expect(await jobs()).toBe(1);
    const fresh = await c.post('/v1/sign-up', { name: 'Someone', email: 'oscar@example.test' });
    expect(await jobs()).toBe(2);
    expect(answerOf(known)).toEqual(answerOf(fresh));
    // Both answered before anything was made or looked up for them.
    expect(await c.rows('oscar@example.test')).toEqual([]);
    await drainJobs(t.app);
    expect(await c.rows('oscar@example.test')).toHaveLength(1);
    expect(await c.rows(member.email)).toEqual(before);
    const code = await c.codeFor(member.email, 1);
    const signedIn = await c.post('/v1/auth/sign-in/email-otp', { email: member.email, otp: code });
    expect(signedIn.statusCode).toBe(200);
  });

  it('counts a parallel sign-up that made the address first as a known address', async () => {
    const email = 'sam.parallel@example.test';
    const waiting = JSON.stringify({ name: 'Sam', email, locale: 'en', cookie: '' });
    await Promise.all(
      ['a', 'b'].map((id) => t.app.redis.set(`${t.app.keyPrefix}code-sign-up:${id}`, waiting)),
    );
    await Promise.all(['a', 'b'].map((id) => runCodeSignUp({ id }, t.app.ctx())));
    expect(await c.rows(email)).toEqual([{ email_verified: false, passwords: 0, accounts: 1 }]);
    await c.codeFor(email, 2);
  });

  it('retries a run that failed before its code went, and drops one whose details expired', async () => {
    const email = 'tess.retry@example.test';
    const key = `${t.app.keyPrefix}code-sign-up:retry`;
    await t.app.redis.set(key, JSON.stringify({ name: 'Tess', email, locale: 'en', cookie: '' }));
    const send = vi
      .spyOn(getAuth(t.app).api, 'sendVerificationOTP')
      .mockRejectedValueOnce(new Error('the code store is down'));
    try {
      await expect(runCodeSignUp({ id: 'retry' }, t.app.ctx())).rejects.toThrow('down');
      expect(await t.app.redis.get(key)).not.toBeNull();
      await runCodeSignUp({ id: 'retry' }, t.app.ctx());
    } finally {
      send.mockRestore();
    }
    expect(await t.app.redis.get(key)).toBeNull();
    expect(await c.rows(email)).toEqual([{ email_verified: false, passwords: 0, accounts: 1 }]);
    await c.codeFor(email, 1);

    const warn = vi.spyOn(t.app.log, 'warn');
    await runCodeSignUp({ id: 'retry' }, t.app.ctx());
    expect(warn).toHaveBeenCalledWith(expect.anything(), expect.stringContaining('dropped'));
    warn.mockRestore();
  });

  it("gives a member's password no session and their reset no code; operators unchanged", async () => {
    const wrong = await c.post('/v1/auth/sign-in/email', {
      email: member.email,
      password: 'not-the-password',
    });
    const right = await c.post('/v1/auth/sign-in/email', {
      email: member.email,
      password: member.password,
    });
    expect(right.statusCode).toBe(401);
    expect(right.json().code).toBe('INVALID_EMAIL_OR_PASSWORD');
    expect(right.json()).toEqual(wrong.json());
    expect(String(right.headers['set-cookie'] ?? '')).not.toContain('session_token=');
    const staff = await c.post('/v1/auth/sign-in/email', {
      email: owner.email,
      password: owner.password,
    });
    expect(staff.statusCode).toBe(200);

    const resets = (to: string) =>
      t.app.outbox.filter((m) => m.to === to && m.template === 'emails.passwordResetCode');
    for (const email of [member.email, owner.email]) {
      const asked = await c.post('/v1/auth/email-otp/request-password-reset', { email });
      expect(asked.statusCode).toBe(200);
    }
    await vi.waitFor(() => expect(resets(owner.email)).toHaveLength(1), WAIT);
    expect(resets(member.email)).toEqual([]);
    // A right code would answer as a wrong one: the member's reset is refused before the code.
    const reset = await c.post('/v1/auth/email-otp/reset-password', {
      email: member.email,
      otp: '123456',
      password: 'a-new-long-password',
    });
    expect(reset.json().code).toBe('INVALID_OTP');
  });

  it('refuses a password where members have none', async () => {
    const res = await c.post('/v1/sign-up', {
      name: 'Pat',
      email: 'pat@example.test',
      password: 'a-long-enough-password',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('password_off');
    expect(await c.rows('pat@example.test')).toEqual([]);
  });
});

describe('sign-up beside passwords', () => {
  let t: TestApp;
  const c = client(() => t);
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('needs a password unless the emailed code is on too', async () => {
    t = await seeded(['password']);
    const res = await c.post('/v1/sign-up', { name: 'Quinn', email: 'quinn@example.test' });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('password_needed');
    expect(await c.rows('quinn@example.test')).toEqual([]);
    await closeAuth(t.app);
    await t.close();

    t = await seeded(['password', 'email-code']);
    const either = await c.post('/v1/sign-up', { name: 'Quinn', email: 'quinn@example.test' });
    expect(either.json()).toEqual({ ok: true, next: 'sign-in-code' });
    // With passwords on, a member's password signs in as before.
    const signedIn = await c.post('/v1/auth/sign-in/email', {
      email: member.email,
      password: member.password,
    });
    expect(signedIn.statusCode).toBe(200);
    const withOne = await c.post('/v1/sign-up', {
      name: 'Ray',
      email: 'ray@example.test',
      password: 'a-long-enough-password',
    });
    expect(withOne.json()).toEqual({ ok: true, next: 'verify-email' });
  });
});
