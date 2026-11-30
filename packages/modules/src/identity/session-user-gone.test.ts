import { runSeeds } from '@buffcore/db';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from './auth.ts';
import { AccountMember, AuthAccount, User } from './entities.ts';
import identity from './manifest.ts';
import { MINIMAL } from './seeds.ts';
import { type Jar, jar } from './testing.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

/** A session whose person is gone (e.g. a reset development database while a browser still holds the cookie). */
describe('identity: a session of a person who no longer exists', () => {
  let t: TestApp;
  const origin = { origin: 'http://localhost:4301' };

  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit] });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  async function signIn({ email, password }: { email: string; password: string }) {
    const cookies = jar();
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/auth/sign-in/email',
      payload: { email, password },
      headers: origin,
    });
    expect(res.statusCode).toBe(200);
    cookies.take(res.headers['set-cookie']);
    return cookies;
  }
  const get = (url: string, cookies: Jar) =>
    t.server.inject({ url, headers: { ...origin, cookie: cookies.header() } });
  const patchMe = (cookies: Jar) =>
    t.server.inject({
      method: 'PATCH',
      url: '/v1/me',
      payload: { name: 'Someone' },
      headers: { ...origin, cookie: cookies.header() },
    });

  /** An answer without its per-request id. */
  const body = (res: { json(): object }) => ({ ...res.json(), requestId: undefined });

  it('answers 401 like any call without a session, on /v1/me and on another route', async () => {
    const cookies = await signIn(MINIMAL.member);
    const none = await get('/v1/me', jar());
    expect(none.statusCode).toBe(401);
    expect((await get('/v1/me', cookies)).statusCode).toBe(200);
    expect((await patchMe(cookies)).statusCode).toBe(200);

    // The session stays in the sign-in library's Redis copy, as after a reset database.
    const em = t.app.orm.em.fork();
    await em.nativeDelete(AccountMember, { userId: MINIMAL.member.id });
    await em.nativeDelete(AuthAccount, { userId: MINIMAL.member.id });
    await em.nativeDelete(User, { id: MINIMAL.member.id });

    const me = await get('/v1/me', cookies);
    expect(me.statusCode).toBe(401);
    expect(body(me)).toEqual(body(none));
    const patched = await patchMe(cookies);
    expect(patched.statusCode).toBe(401);
    expect(body(patched)).toEqual(body(none));
  });
});
