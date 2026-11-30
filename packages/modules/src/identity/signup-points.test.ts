import { defineProduct } from '@buffcore/config';
import { runSeeds, uuidv7 } from '@buffcore/db';
import { BUFFCORE_VERSION, type Ctx } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { closeAuth } from './auth.ts';
import { Account, User } from './entities.ts';
import identity from './manifest.ts';
import { giveAccount } from './new-account.ts';
import { MINIMAL, seedPerson } from './seeds.ts';
import { onSignup, type Signup, signupCookieValues } from './signup-points.ts';

let t: TestApp;
let refuse = false;
const seen: Signup[] = [];
let seenContext: Ctx | undefined;
beforeAll(async () => {
  t = await createTestApp({
    product: defineProduct({
      name: 'test',
      buffcore: BUFFCORE_VERSION,
      platforms: ['web'],
      locales: ['en'],
      features: [],
      signIn: { leakedPasswords: 'off' },
    }),
    modules: [
      identity,
      {
        key: 'signupobserver',
        description: 'Observe new accounts inside their sign-up transaction.',
        contributes: [
          onSignup.add(async (ctx, signup) => {
            expect(await ctx.em.count(Account, { id: signup.accountId })).toBe(1);
            seenContext = ctx;
            seen.push(signup);
            if (refuse) {
              await ctx.em.nativeUpdate(Account, { id: signup.accountId }, { timeZone: 'UTC' });
              throw new Error(`declined: ${signup.cookies.example_ref}`);
            }
          }),
        ],
      },
      {
        key: 'signupafter',
        description: 'Run after a failing subscriber, in another savepoint.',
        contributes: [
          onSignup.add(async (ctx, signup) => {
            await ctx.em.nativeUpdate(
              Account,
              { id: signup.accountId },
              { signupSource: 'continued' },
            );
          }),
        ],
      },
    ],
  });
  await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
});
afterAll(async () => {
  await closeAuth(t.app);
  await t?.close();
});

it('calls the additive sign-up hook with the new account, creation time and parsed cookies', async () => {
  const id = uuidv7();
  await seedPerson(t.app.orm.em.fork(), t.app, {
    id,
    name: 'Pat Example',
    email: 'hook-signup@example.test',
    locale: 'es',
  });
  await giveAccount(t.app.ctx(), { id, locale: 'es' }, 'example_ref=opaque');
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatchObject({
    userId: id,
    cookies: { example_ref: 'opaque' },
    at: expect.any(Date),
  });
  expect(
    (await t.app.orm.em.fork().findOneOrFail(Account, { id: seen[0]?.accountId })).defaultLocale,
  ).toBe('es');
});

it('preserves the signed-in sign-up request context and keeps only the referral cookie', async () => {
  const session = await t.server.inject({
    method: 'POST',
    url: '/v1/auth/sign-in/email',
    payload: { email: MINIMAL.member.email, password: MINIMAL.member.password },
  });
  expect(session.statusCode).toBe(200);
  const sessionCookies = [session.headers['set-cookie'] ?? []]
    .flat()
    .map((value) => value.split(';')[0]);
  expect(sessionCookies.some((value) => value?.startsWith('test.session_token='))).toBe(true);
  const cookie = [
    ...sessionCookies,
    'example_ref=referral-token',
    'test.other_auth=secret',
    '__Secure-test.session_token=secure-secret',
    '__Secure-test.other_auth=another-secret',
  ].join('; ');
  const response = await t.server.inject({
    method: 'POST',
    url: '/v1/sign-up',
    headers: { cookie, 'x-request-id': 'review-signup-req' },
    payload: {
      name: 'Pat Example',
      email: 'cookie-signup@example.test',
      password: 'a-long-password',
    },
  });
  expect(response.statusCode).toBe(200);
  expect(seenContext?.requestId).toBe('review-signup-req');
  expect(seenContext?.actor).toMatchObject({ kind: 'member', id: MINIMAL.member.id });
  expect(seenContext?.accountId).toBe(seen.at(-1)?.accountId);
  expect(seen.at(-1)?.cookies).toEqual({ example_ref: 'referral-token' });
  expect(seen.at(-1)).not.toHaveProperty('cookie');
});

it('keeps the person, account and later subscribers when a subscriber throws; its writes roll back', async () => {
  const before = await t.app.orm.em.fork().count(Account, {});
  refuse = true;
  const warning = vi.spyOn(t.app.log, 'warn');
  const response = await t.server.inject({
    method: 'POST',
    url: '/v1/sign-up',
    headers: { cookie: 'example_ref=must-not-be-logged' },
    payload: {
      name: 'Pat Example',
      email: 'surviving-signup@example.test',
      password: 'a-long-password',
    },
  });
  expect(response.statusCode).toBe(200);
  expect(await t.app.orm.em.fork().count(Account, {})).toBe(before + 1);
  const signup = seen.at(-1);
  expect(
    await t.app.orm.em
      .fork()
      .count(User, { id: signup?.userId, email: 'surviving-signup@example.test' }),
  ).toBe(1);
  const account = await t.app.orm.em.fork().findOneOrFail(Account, { id: signup?.accountId });
  expect(account.timeZone).toBeNull();
  expect(account.signupSource).toBe('continued');
  const rows = await t.app.orm.em
    .fork()
    .execute('select 1 from account_members where account_id = ? and user_id = ?', [
      signup?.accountId,
      signup?.userId,
    ]);
  expect(rows).toHaveLength(1);
  expect(warning).toHaveBeenCalledWith(
    { subscriber: 'signupobserver' },
    'Sign-up subscriber failed',
  );
  expect(JSON.stringify(warning.mock.calls)).not.toContain('must-not-be-logged');
  warning.mockRestore();
});

it('parses only non-auth cookies, preserving values and rejecting both secure identity prefixes', () => {
  const cookies = signupCookieValues(
    'test',
    'test.session_token=x; __Secure-test.auth=y; __Host-test.auth=z; test.other=x; testish.ref=kept; ref=a=b; bad; =empty; ref=second',
  );
  expect(cookies).toEqual({ 'testish.ref': 'kept', ref: 'a=b' });
  expect(Object.isFrozen(cookies)).toBe(true);
  expect(signupCookieValues('test')).toEqual({});
  // With no product name, the sign-in library names its cookies better-auth.*.
  expect(signupCookieValues('', 'better-auth.session_token=x; ref=kept')).toEqual({ ref: 'kept' });
});
