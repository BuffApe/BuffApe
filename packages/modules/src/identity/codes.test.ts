import { runSeeds } from '@buffcore/db';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from './auth.ts';
import identity from './manifest.ts';
import { MINIMAL } from './seeds.ts';
import { answerOf as answer, holdMail, mailService, testMail } from './testing.ts';

const { owner, member } = MINIMAL;
const NOBODY = 'nobody@example.test';
const WAIT = { timeout: 10_000 };

/** Sign-in and address-check codes say nothing about whether an address has an account. */
describe('emailed codes: sign-in and address checks', () => {
  let t: TestApp;
  const origin = { origin: 'http://localhost:4301' };

  beforeAll(async () => {
    t = await createTestApp({
      modules: [identity, audit, testMail],
      product: { signIn: { methods: ['password', 'email-code'] } },
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterEach(() => {
    mailService.release();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  const post = (url: string, payload: object) =>
    t.server.inject({ method: 'POST', url, payload, headers: origin });
  const askCode = (email: string, type: string) =>
    post('/v1/auth/email-otp/send-verification-otp', { email, type });
  const codeMails = (to: string) =>
    t.app.outbox.filter((m) => m.to === to && m.template === 'emails.signInCode');
  /** Ask for a code and read it from its email, which goes out after the answer. */
  async function askAndRead(email: string, type: string): Promise<string> {
    const before = codeMails(email).length;
    expect((await askCode(email, type)).statusCode).toBe(200);
    await vi.waitFor(() => expect(codeMails(email)).toHaveLength(before + 1), WAIT);
    return codeMails(email).at(-1)?.subject.slice(0, 6) ?? '';
  }

  it('answers before the code is sent, so a slow email service shows nothing', async () => {
    holdMail();
    const sent = codeMails(member.email).length;
    for (const type of ['sign-in', 'email-verification']) {
      // The email is held: an answer that waited for it would never come.
      const known = await askCode(member.email, type);
      const unknown = await askCode(NOBODY, type);
      expect([known.statusCode, unknown.statusCode]).toEqual([200, 200]);
    }
    expect(answer(await askCode(member.email, 'sign-in'))).toEqual(
      answer(await askCode(NOBODY, 'sign-in')),
    );
    mailService.release();
    await vi.waitFor(() => expect(codeMails(member.email)).toHaveLength(sent + 3), WAIT);
    expect(t.app.outbox.some((m) => m.to === NOBODY)).toBe(false);
  });

  const paths = [
    { type: 'sign-in', url: '/email-otp/check-verification-otp' },
    { type: 'email-verification', url: '/email-otp/check-verification-otp' },
    { type: 'sign-in', url: '/sign-in/email-otp' },
    { type: 'email-verification', url: '/email-otp/verify-email' },
  ];
  for (const { type, url } of paths) {
    it(`answers a code out of tries as a wrong one: ${type} at ${url}`, async () => {
      const code = await askAndRead(member.email, type);
      expect((await askCode(NOBODY, type)).statusCode).toBe(200);
      const tryCode = (email: string, otp: string) => post(`/v1/auth${url}`, { email, type, otp });
      for (let i = 0; i < 4; i++) {
        const known = await tryCode(member.email, '000000');
        expect(answer(known)).toEqual(answer(await tryCode(NOBODY, '000000')));
        expect(known.json().code).toBe('INVALID_OTP');
      }
      // Three tries spent the code: the right one no longer works, and still answers alike.
      const spent = await tryCode(member.email, code);
      expect(answer(spent)).toEqual(answer(await tryCode(NOBODY, code)));
    });
  }

  it('answers staff’s wrong code as anyone’s, and tells only the right code to use the password', async () => {
    const code = await askAndRead(owner.email, 'sign-in');
    const signIn = (email: string, otp: string) =>
      post('/v1/auth/sign-in/email-otp', { email, otp });
    const wrong = await signIn(owner.email, '000000');
    expect(answer(wrong)).toEqual(answer(await signIn(NOBODY, '000000')));
    const right = await signIn(owner.email, code);
    expect(right.statusCode).toBe(403);
    expect(right.json().code).toBe('USE_PASSWORD');
    expect(right.headers['set-cookie']).toBeUndefined();
  });
});
