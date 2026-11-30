import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuditLog } from '../audit/entities.ts';
import audit from '../audit/manifest.ts';
import { closeAuth } from './auth.ts';
import { Operator, User } from './entities.ts';
import identity from './manifest.ts';
import { addOwner } from './owners.ts';
import { jar } from './testing.ts';

describe('identity: the first Owner from the command line', () => {
  let t: TestApp;
  const origin = { origin: 'http://localhost:4301' };
  const password = 'made-up-owner-password';

  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit] });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  const add = (
    email: string,
    options: { another?: boolean; name?: string } = {},
    typed = password,
  ) => {
    const ask = vi.fn(async () => typed);
    return { ask, done: addOwner(t.app.ctx(), { email, ...options }, ask) };
  };

  it('makes an Owner who signs in with the password and must set up two-step sign-in', async () => {
    const { done } = add(' Ada@Example.test ');
    const { userId, email } = await done;
    expect(email).toBe('ada@example.test');
    const em = t.app.orm.em.fork();
    expect(await em.findOneOrFail(User, { id: userId })).toMatchObject({
      name: 'ada',
      emailVerified: true,
      locale: 'en',
    });
    expect(await em.findOneOrFail(Operator, { userId })).toMatchObject({
      roles: ['owner'],
      status: 'active',
    });

    const cookies = jar();
    const signIn = await t.server.inject({
      method: 'POST',
      url: '/v1/auth/sign-in/email',
      payload: { email, password },
      headers: origin,
    });
    expect(signIn.statusCode).toBe(200);
    cookies.take(signIn.headers['set-cookie']);
    const me = await t.server.inject({
      url: '/v1/me',
      headers: { ...origin, cookie: cookies.header() },
    });
    expect(me.json().operator).toEqual({ roles: ['owner'], needsTwoFactor: true, approves: true });

    const rows = await em.find(AuditLog, { action: 'ape owner add' });
    expect(rows).toEqual([
      expect.objectContaining({
        actorKind: 'system',
        via: 'cli',
        objectType: 'operator',
        objectId: userId,
        result: 'ok',
      }),
    ]);
    expect(JSON.stringify(rows)).not.toContain(password);
  });

  it('refuses a second Owner unless told to add another, before asking for a password', async () => {
    const refused = add('grace@example.test');
    await expect(refused.done).rejects.toThrow(/An Owner already exists\. .* --another/);
    expect(refused.ask).not.toHaveBeenCalled();

    const another = add('grace@example.test', { another: true, name: 'Grace Hopper' });
    const { userId } = await another.done;
    const em = t.app.orm.em.fork();
    expect((await em.findOneOrFail(User, { id: userId })).name).toBe('Grace Hopper');
    expect(await em.count(Operator, { roles: { $contains: ['owner'] } })).toBe(2);
    const row = await em.findOneOrFail(AuditLog, { objectId: userId });
    expect(row.detail).toEqual({ another: true });
  });

  it('refuses an address that signs in already, or no address, before asking', async () => {
    const taken = add('ADA@example.test', { another: true });
    await expect(taken.done).rejects.toThrow('ada@example.test already signs in here');
    const none = add('not an address', { another: true });
    await expect(none.done).rejects.toThrow('not an address is not an email address.');
    expect([taken.ask, none.ask].every((ask) => ask.mock.calls.length === 0)).toBe(true);
  });

  it('refuses a password too short or too long, and writes nothing', async () => {
    for (const typed of ['short', 'x'.repeat(129)]) {
      const { done } = add('linus@example.test', { another: true }, typed);
      await expect(done).rejects.toThrow('The password must be 10 to 128 characters long.');
    }
    expect(await t.app.orm.em.fork().count(User, { email: 'linus@example.test' })).toBe(0);
  });
});
