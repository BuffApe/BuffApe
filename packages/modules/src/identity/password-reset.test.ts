import { setTimeout as sleep } from 'node:timers/promises';
import { runSeeds } from '@buffcore/db';
import type { OutgoingMail } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from './auth.ts';
import { RESET_CODES_PER_HOUR, resetCodesKey } from './auth-rules.ts';
import identity from './manifest.ts';
import { MINIMAL } from './seeds.ts';
import {
  answerOf as answer,
  holdMail,
  type Jar,
  jar,
  mailService,
  testMail,
  totp,
} from './testing.ts';

const { owner, member } = MINIMAL;
const NOBODY = 'nobody@example.test';
const WAIT = { timeout: 10_000 };

describe('password reset by emailed code', () => {
  let t: TestApp;
  const origin = { origin: 'http://localhost:4301' };

  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit, testMail] });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterEach(async () => {
    vi.useRealTimers();
    mailService.release();
    mailService.down = false;
    for (const email of [owner.email, member.email, NOBODY])
      await t.app.redis.del(resetCodesKey(t.app, email));
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  const post = (url: string, payload: object, headers: Record<string, string> = {}) =>
    t.server.inject({ method: 'POST', url, payload, headers: { ...origin, ...headers } });
  const me = (headers: Record<string, string>) =>
    t.server.inject({ url: '/v1/me', headers: { ...origin, ...headers } });
  const askCode = (email: string) => post('/v1/auth/email-otp/request-password-reset', { email });
  const reset = (email: string, otp: string, password: string) =>
    post('/v1/auth/email-otp/reset-password', { email, otp, password });

  const resetMails = (to: string): OutgoingMail[] =>
    t.app.outbox.filter((m) => m.to === to && m.template === 'emails.passwordResetCode');
  const changedMails = (to: string): OutgoingMail[] =>
    t.app.outbox.filter((m) => m.to === to && m.template === 'emails.passwordChanged');
  const codeIn = (mail: OutgoingMail | undefined) => mail?.text.match(/\b\d{6}\b/)?.[0] ?? '';
  /** Ask for a code and read it from the email, which is sent without the answer waiting. */
  async function askAndRead(email: string): Promise<string> {
    const before = resetMails(email).length;
    expect((await askCode(email)).statusCode).toBe(200);
    await vi.waitFor(() => expect(resetMails(email)).toHaveLength(before + 1), WAIT);
    return codeIn(resetMails(email).at(-1));
  }
  async function signIn(email: string, password: string) {
    const cookies = jar();
    const res = await post('/v1/auth/sign-in/email', { email, password });
    cookies.take(res.headers['set-cookie']);
    return { res, cookies, token: String(res.headers['set-auth-token'] ?? '') };
  }
  const withCookies = (cookies: Jar) => ({ cookie: cookies.header() });

  it('answers an address with an account and one without alike, and emails only the first', async () => {
    const answers = await Promise.all([member.email, owner.email, NOBODY].map(askCode));
    expect(answers.map(answer)).toEqual(Array(3).fill(answer(answers[2] as never)));
    expect(answer(answers[0] as never)).toMatchObject({ status: 200, body: '{"success":true}' });
    await vi.waitFor(() => expect(resetMails(owner.email)).toHaveLength(1), WAIT);
    await vi.waitFor(() => expect(resetMails(member.email)).toHaveLength(1), WAIT);
    expect(t.app.outbox.some((m) => m.to === NOBODY)).toBe(false);

    // Wrong codes answer alike too, even once the address's real code runs out of tries.
    for (let i = 0; i < 4; i++) {
      const known = await reset(member.email, '000000', 'a-new-long-password');
      const unknown = await reset(NOBODY, '000000', 'a-new-long-password');
      expect(answer(known)).toEqual(answer(unknown));
      expect(answer(known)).toMatchObject({
        status: 400,
        body: expect.stringContaining('"code":"INVALID_OTP"'),
      });
    }
    // Three tries spent the code: the right one no longer works, and still answers alike.
    const spent = await reset(member.email, codeIn(resetMails(member.email)[0]), 'long-enough-1');
    expect(answer(spent)).toEqual(answer(await reset(NOBODY, '123456', 'long-enough-1')));
  });

  it('answers before the email is sent, so a slow email service shows nothing', async () => {
    holdMail();
    const sent = resetMails(member.email).length;
    for (const email of [NOBODY, member.email]) {
      // The email is held: an answer that waited for it would never come.
      expect((await askCode(email)).statusCode).toBe(200);
    }
    mailService.release();
    await vi.waitFor(() => expect(resetMails(member.email)).toHaveLength(sent + 1), WAIT);
  });

  it('answers alike when the email fails, and the failure reaches error tracking', async () => {
    mailService.down = true;
    mailService.errors.length = 0;
    const failed = await askCode(member.email);
    expect(answer(failed)).toEqual(answer(await askCode(NOBODY)));
    await vi.waitFor(() => expect(mailService.errors).toHaveLength(1), WAIT);
    expect(String(mailService.errors[0])).toContain('The email service is down');
    // A body without an address is the library's to refuse, and counts toward nothing.
    expect((await post('/v1/auth/email-otp/request-password-reset', {})).statusCode).toBe(400);
  });

  it('emails the code in the person’s language', async () => {
    await t.app.orm.em
      .fork()
      .execute("update users set locale = 'es-US' where id = ?", [member.id]);
    const code = await askAndRead(member.email);
    const mail = resetMails(member.email).at(-1);
    expect(mail?.subject).toBe('Restablece tu contraseña de test');
    expect(mail?.text).toContain(code);
    expect(mail?.text).toContain('Sirve una vez, durante 10 minutos.');
    await askAndRead(owner.email);
    expect(resetMails(owner.email).at(-1)?.subject).toBe('Reset your test password');

    // Without a language of their own, a person gets the product's first.
    const em = t.app.orm.em.fork();
    await em.execute('update users set locale = null where id = ?', [owner.id]);
    await askAndRead(owner.email);
    expect(resetMails(owner.email).at(-1)?.subject).toBe('Reset your test password');
    await em.execute("update users set locale = 'en' where id = ?", [owner.id]);
  });

  // The first test to change a password, so no earlier one's email is still on its way.
  it('tells the person their password changed, in their language, after a reset or a change', async () => {
    expect((await reset(member.email, '000000', 'a-new-long-password')).statusCode).toBe(400);
    const code = await askAndRead(member.email);
    expect((await reset(member.email, code, 'a-new-long-password')).statusCode).toBe(200);
    await vi.waitFor(() => expect(changedMails(member.email)).toHaveLength(1), WAIT);
    const [mail] = changedMails(member.email);
    expect(mail?.subject).toBe('Se cambió tu contraseña de test');
    expect(mail?.text).toContain('Si no fuiste tú, primero cambia la contraseña de tu correo.');

    // Signed in: a wrong current password changes nothing; the right one tells them again.
    const { cookies } = await signIn(member.email, 'a-new-long-password');
    const change = (currentPassword: string) =>
      post(
        '/v1/auth/change-password',
        { currentPassword, newPassword: member.password },
        withCookies(cookies),
      );
    expect((await change('not-the-password')).statusCode).toBe(400);
    expect((await change('a-new-long-password')).statusCode).toBe(200);
    await vi.waitFor(() => expect(changedMails(member.email)).toHaveLength(2), WAIT);
    await sleep(200); // the refused reset and change sent nothing
    expect(changedMails(member.email)).toHaveLength(2);
    expect(changedMails(NOBODY)).toHaveLength(0);
  });

  it('sets the new password with a code that works once, within 10 minutes', async () => {
    const code = await askAndRead(member.email);
    const short = await reset(member.email, code, 'too-short');
    expect(short.json().code).toBe('PASSWORD_TOO_SHORT');

    const done = await reset(member.email, code, 'first-new-password');
    expect(done.json()).toEqual({ success: true });
    expect(done.headers['set-cookie']).toBeUndefined(); // a reset signs nobody in
    const again = await reset(member.email, code, 'second-new-password');
    expect(again.json().code).toBe('INVALID_OTP');
    expect((await signIn(member.email, 'first-new-password')).res.statusCode).toBe(200);
    expect((await signIn(member.email, 'second-new-password')).res.statusCode).toBe(401);

    // Ten minutes after it was sent, a code is refused, as a wrong one is; just before, it works.
    const late = await askAndRead(member.email);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 10 * 60_000 + 1_000 });
    expect(answer(await reset(member.email, late, 'too-late-password'))).toEqual(
      answer(await reset(NOBODY, late, 'too-late-password')),
    );
    vi.useRealTimers();
    const inTime = await askAndRead(member.email);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 9 * 60_000 + 50_000 });
    expect((await reset(member.email, inTime, 'member-dev-password')).statusCode).toBe(200);
  });

  it('ends every session of the person, and nobody else’s', async () => {
    const browser = await signIn(member.email, member.password);
    const phone = await signIn(member.email, member.password);
    const other = await signIn(owner.email, owner.password);
    const bearer = { authorization: `Bearer ${phone.token}` };
    expect(phone.token).not.toBe('');
    expect((await me(withCookies(browser.cookies))).statusCode).toBe(200);
    expect((await me(bearer)).statusCode).toBe(200);

    const code = await askAndRead(member.email);
    expect((await reset(member.email, code, member.password)).statusCode).toBe(200);
    expect((await me(withCookies(browser.cookies))).statusCode).toBe(401);
    expect((await me(withCookies(phone.cookies))).statusCode).toBe(401);
    expect((await me(bearer)).statusCode).toBe(401);
    expect((await me(withCookies(other.cookies))).statusCode).toBe(200);
  });

  it(`refuses the code after ${RESET_CODES_PER_HOUR} in an hour, for any address alike`, async () => {
    const codes = [];
    for (let i = 0; i < RESET_CODES_PER_HOUR; i++) codes.push(await askAndRead(member.email));
    const sent = resetMails(member.email).length;
    const refused = await askCode(member.email);
    expect(refused.statusCode).toBe(429);
    expect(refused.json().code).toBe('TOO_MANY_CODES');
    expect(answer(await askCode('Member@Example.TEST'))).toEqual(answer(refused));
    for (let i = 0; i < RESET_CODES_PER_HOUR; i++)
      expect((await askCode(NOBODY)).statusCode).toBe(200);
    expect(answer(await askCode(NOBODY))).toEqual(answer(refused));
    await sleep(200); // nothing more is on its way
    expect(resetMails(member.email)).toHaveLength(sent);

    // Counted for an hour, per address: another address still gets one.
    const ttl = await t.app.redis.ttl(resetCodesKey(t.app, member.email));
    expect(ttl).toBeGreaterThan(3_500);
    expect(ttl).toBeLessThanOrEqual(3_600);
    expect(await askAndRead(owner.email)).toMatch(/^\d{6}$/);

    // Each new code replaces the last; the refusal spoiled none.
    expect((await reset(member.email, codes[0] as string, 'a-new-long-password')).statusCode).toBe(
      400,
    );
    expect((await reset(member.email, codes[2] as string, member.password)).statusCode).toBe(200);
  });

  it('offers no other way to reset, and never takes a reset code anywhere else', async () => {
    const email = member.email;
    const paths: [string, object][] = [
      ['/v1/auth/forget-password/email-otp', { email }],
      ['/v1/auth/request-password-reset', { email, redirectTo: 'http://localhost:4302' }],
      ['/v1/auth/reset-password', { newPassword: 'a-new-long-password', token: 'anything' }],
      ['/v1/auth/email-otp/send-verification-otp', { email, type: 'forget-password' }],
    ];
    const sent = resetMails(email).length;
    for (const [url, payload] of paths) expect((await post(url, payload)).statusCode).toBe(404);
    await sleep(200); // nothing is on its way
    expect(resetMails(email)).toHaveLength(sent);

    const code = await askAndRead(email);
    const check = await post('/v1/auth/email-otp/check-verification-otp', {
      email,
      type: 'forget-password',
      otp: code,
    });
    expect(check.statusCode).toBe(404);
    expect((await reset(email, code, member.password)).statusCode).toBe(200);
  });

  it('still asks an operator for their authenticator after a reset', async () => {
    const before = await signIn(owner.email, owner.password);
    const enable = await post(
      '/v1/auth/two-factor/enable',
      { password: owner.password },
      withCookies(before.cookies),
    );
    before.cookies.take(enable.headers['set-cookie']);
    const { totpURI } = enable.json();
    const verify = await post(
      '/v1/auth/two-factor/verify-totp',
      { code: totp(totpURI) },
      withCookies(before.cookies),
    );
    before.cookies.take(verify.headers['set-cookie']);
    expect((await me(withCookies(before.cookies))).json().user.twoFactorEnabled).toBe(true);

    const code = await askAndRead(owner.email);
    const done = await reset(owner.email, code, 'owner-new-password');
    expect(done.statusCode).toBe(200);
    expect(done.headers['set-cookie']).toBeUndefined();
    expect((await me(withCookies(before.cookies))).statusCode).toBe(401);

    // The new password alone opens nothing: the authenticator is still asked for.
    const after = await signIn(owner.email, 'owner-new-password');
    expect(after.res.json().twoFactorRedirect).toBe(true);
    expect((await me(withCookies(after.cookies))).statusCode).toBe(401);
    const second = await post(
      '/v1/auth/two-factor/verify-totp',
      { code: totp(totpURI) },
      withCookies(after.cookies),
    );
    after.cookies.take(second.headers['set-cookie']);
    const operators = await t.server.inject({
      url: '/v1/admin/operators',
      headers: { ...origin, ...withCookies(after.cookies) },
    });
    expect(operators.statusCode).toBe(200);
    expect(operators.json().items[0]).toMatchObject({ email: owner.email, twoFactorEnabled: true });
    await vi.waitFor(() => expect(changedMails(owner.email)).toHaveLength(1), WAIT);
  });
});
