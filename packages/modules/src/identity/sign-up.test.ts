// Sign-up, open to anyone (BC-D29): an address that already has an account gets the same answer
// and an email, and nothing is made; the bot check; passwords found in known leaks.
import { createHash } from 'node:crypto';
import { runSeeds } from '@buffcore/db';
import { fakeHttp, type HttpRequest, type OutgoingMail } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from './auth.ts';
import { botCheckOf, TURNSTILE_TEST_KEYS, TURNSTILE_VERIFY_URL } from './bot-check.ts';
import { PWNED_RANGE_URL } from './leaked-passwords.ts';
import identity from './manifest.ts';
import { MINIMAL } from './seeds.ts';

const { member } = MINIMAL;
const WAIT = { timeout: 10_000 };
/** Made-up Turnstile keys and answers: nothing here is a real key. */
const KEYS = { TURNSTILE_SITE_KEY: 'made-up-site-key', TURNSTILE_SECRET_KEY: 'made-up-secret' };
const HUMAN = 'made-up-answer-of-a-person';
const LEAKED = 'leaked-password-123';

const sha1 = (s: string) => createHash('sha1').update(s).digest('hex').toUpperCase();
const leakedHash = sha1(LEAKED);

/** Cloudflare passes HUMAN only; the range of LEAKED's hash holds it (and padding at 0). */
const http = fakeHttp({
  [`POST ${TURNSTILE_VERIFY_URL}`]: (req: HttpRequest) => ({
    body: { success: (req.body as { response?: string }).response === HUMAN },
  }),
  [`GET ${PWNED_RANGE_URL}${leakedHash.slice(0, 5)}`]: {
    body: `0000000000000000000000000000000000A:0\r\n${leakedHash.slice(5)}:42\r\n`,
  },
});

describe('sign-up', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit], http, env: KEYS });
    const em = t.app.orm.em.fork();
    await runSeeds(em, 'minimal', t.app.seedSets(), t.app);
    // The member reads in Spanish.
    await em.execute("update users set locale = 'es' where id = ?", [member.id]);
  });
  beforeEach(() => {
    http.calls.length = 0;
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  const signUp = (email: string, extra: object = {}) =>
    t.server.inject({
      method: 'POST',
      url: '/v1/sign-up',
      payload: { name: 'Pat Example', email, password: 'a-long-password', check: HUMAN, ...extra },
      headers: { origin: 'http://localhost:4302' },
    });
  const count = async (sql: string, params: unknown[] = []) =>
    Number((await t.app.orm.em.fork().execute<{ n: string }[]>(sql, params))[0]?.n);
  const accounts = () => count('select count(*) as n from accounts');
  const users = () => count('select count(*) as n from users');
  const mails = (to: string): OutgoingMail[] => t.app.outbox.filter((m) => m.to === to);

  it('keeps the account-creation SQL for a fresh sign-up at the a0b14dd5 baseline', async () => {
    const queries = vi.spyOn(t.app.orm.config.getLogger(), 'logQuery');
    try {
      const response = await signUp('sql-baseline@example.test');
      expect(response.statusCode).toBe(200);
      const accountQueries = queries.mock.calls
        .map(([entry]) => entry.query)
        // The verification email looks up its language independently of account creation.
        .filter((query) => query !== 'select locale from users where email = ?');
      expect(accountQueries).toEqual([
        'begin',
        expect.stringMatching(/^select count\(\*\).* from "accounts"/),
        expect.stringMatching(/^insert into "account_members"/),
        expect.stringMatching(/^insert into "accounts"/),
        'commit',
      ]);
    } finally {
      queries.mockRestore();
    }
  }, 120_000);

  it('answers a taken address as a new one, makes nothing, and emails it once to sign in', async () => {
    const before = await accounts();
    const taken = await signUp(member.email.toUpperCase());
    expect(taken.statusCode).toBe(200);
    expect(taken.json()).toEqual({ ok: true, next: 'verify-email' });
    expect(await accounts()).toBe(before);
    await vi.waitFor(() => expect(mails(member.email)).toHaveLength(1), WAIT);
    const [mail] = mails(member.email);
    expect(mail?.template).toBe('emails.accountExists');
    expect(mail?.subject).toBe('Ya tienes una cuenta de test');
    expect(mail?.text).toContain('¿Olvidaste tu contraseña?');

    // Someone new gets a code and their own account, as its owner.
    const fresh = await signUp('pat@example.test');
    expect(fresh.statusCode).toBe(taken.statusCode);
    expect(fresh.json()).toEqual(taken.json());
    expect(await accounts()).toBe(before + 1);
    await vi.waitFor(() => expect(mails('pat@example.test')).toHaveLength(1), WAIT);
    expect(mails('pat@example.test')[0]?.template).toBe('emails.signInCode');
    expect(mails(member.email)).toHaveLength(1);
    const owners = await count(
      `select count(*) as n from account_members m join users u on u.id = m.user_id
       where u.email = 'pat@example.test' and m.role = 'owner' and m.is_primary`,
    );
    expect(owners).toBe(1);
  });

  it('asks Turnstile about each answer, and refuses a missing or failed one before anything', async () => {
    const before = await users();
    for (const extra of [{ check: undefined }, { check: 'a-bot-guessing' }]) {
      const res = await signUp('bot@example.test', extra);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({
        code: 'bot_check_failed',
        messageKey: 'identity.errors.botCheckFailed',
      });
    }
    expect(await users()).toBe(before);
    const asked = http.calls.filter((c) => c.url === TURNSTILE_VERIFY_URL);
    expect(asked).toHaveLength(1);
    expect(asked[0]?.body).toEqual({ secret: 'made-up-secret', response: 'a-bot-guessing' });
  });

  it('refuses a password found in leaks, sending only the first 5 characters of its hash', async () => {
    const before = await users();
    const res = await signUp('leaky@example.test', { password: LEAKED });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      code: 'password_leaked',
      messageKey: 'identity.errors.passwordLeaked',
    });
    expect(await users()).toBe(before);
    const range = http.calls.find((c) => c.url.startsWith(PWNED_RANGE_URL));
    expect(range?.url).toBe(`${PWNED_RANGE_URL}${leakedHash.slice(0, 5)}`);
    expect(range?.headers).toEqual({ 'add-padding': 'true' });
    expect(JSON.stringify(http.calls)).not.toContain(LEAKED);
  });

  it('takes the password when the leak check is out of reach', async () => {
    // The fake answers no other range: the check can't be read, and sign-up goes on.
    expect((await signUp('outage@example.test')).statusCode).toBe(200);
  });

  it('uses Cloudflare’s test keys in development, the product’s keys when set, and none else', () => {
    const env = (APE_ENV: string, keys = {}) => ({ env: { APE_ENV, ...keys } }) as never;
    expect(botCheckOf(env('development'))?.siteKey).toBe(TURNSTILE_TEST_KEYS.siteKey);
    expect(botCheckOf(env('production', KEYS))?.siteKey).toBe('made-up-site-key');
    expect(botCheckOf(env('production'))).toBeNull();
    expect(botCheckOf(env('test'))).toBeNull();
  });
});
