import { runSeeds, uuidv7 } from '@buffcore/db';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from './auth.ts';
import { Account, AccountMember, User } from './entities.ts';
import identity from './manifest.ts';
import { MINIMAL } from './seeds.ts';

const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
const support = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['support'] });
const member = actAs({ kind: 'member', id: MINIMAL.member.id, accountIds: [MINIMAL.account.id] });

describe('identity: People (accounts)', () => {
  let t: TestApp;
  /** Accounts added to the seeded one, oldest first. */
  const extra: { id: string; displayId: string }[] = [];

  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit] });
    const em = t.app.orm.em.fork();
    await runSeeds(em, 'minimal', t.app.seedSets(), t.app);
    // Four more households, created a second apart; the first has two adults.
    const people = [
      ['A-JR4TXM', 'Jordan Rivera', 'jordan.rivera@example.test'],
      ['A-LQ7P2K', 'Lucía Quispe', 'lucia@example.test'],
      ['A-ZN3W9C', 'Zoë Nakamura', 'zoe@example.test'],
      ['A-ZN8B5D', '100% Parent', 'parent_100@example.test'],
    ] as const;
    for (const [i, [displayId, name, email]] of people.entries()) {
      const now = new Date();
      const user = em.create(User, {
        name,
        email,
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      });
      const account = em.create(Account, {
        id: uuidv7(Date.now() - (people.length - i) * 1000),
        displayId,
        kind: 'default',
      });
      em.create(AccountMember, {
        accountId: account.id,
        userId: user.id,
        role: 'owner',
        isPrimary: true,
      });
      extra.push({ id: account.id, displayId });
      await em.flush();
    }
    // Casey hasn't confirmed their address yet.
    const second = em.create(User, {
      name: 'Casey Rivera',
      email: 'casey@example.test',
      emailVerified: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    em.create(AccountMember, {
      accountId: extra[0]?.id ?? '',
      userId: second.id,
      role: 'guardian',
      isPrimary: false,
    });
    await em.flush();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  const search = async (query: string, headers = owner) =>
    (await t.server.inject({ url: `/v1/admin/accounts${query}`, headers })).json();
  const found = async (q: string) =>
    (await search(`?q=${encodeURIComponent(q)}`)).items.map(
      (a: { displayId: string }) => a.displayId,
    );
  const auditRows = () =>
    t.app.orm.em
      .fork()
      .execute<{ action: string; object_id: string | null; result: string; actor_id: string }[]>(
        'select action, object_id, result, actor_id from audit_log order by id',
      );

  it('finds the seeded account by part of a member’s email or name', async () => {
    expect(await found('member@exa')).toEqual(['A-MINI01']);
    expect(await found('MIA mem')).toEqual(['A-MINI01']);
    const { items } = await search('?q=member%40example');
    expect(items).toEqual([
      {
        id: MINIMAL.account.id,
        displayId: 'A-MINI01',
        kind: 'default',
        createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
        memberCount: 1,
      },
    ]);
  });

  it('finds by display ID or its start, counts every member, and shows nothing personal', async () => {
    expect(await found('A-MIN')).toEqual(['A-MINI01']);
    expect(await found('a-zn')).toEqual(['A-ZN8B5D', 'A-ZN3W9C']);
    // Casey is a member of Jordan's account: found by name, and the count includes both adults.
    const { items } = await search('?q=casey');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ displayId: 'A-JR4TXM', memberCount: 2 });
    expect(Object.keys(items[0]).sort()).toEqual(
      ['createdAt', 'displayId', 'id', 'kind', 'memberCount'].sort(),
    );
    expect(JSON.stringify(items)).not.toMatch(/casey|rivera|example\.test/i);
  });

  it('finds nothing for a stranger, and takes % and _ as plain characters', async () => {
    expect(await found('nobody@nowhere')).toEqual([]);
    expect(await found('%')).toEqual(['A-ZN8B5D']);
    expect(await found('parent_1')).toEqual(['A-ZN8B5D']);
    expect(await found('parent-1')).toEqual([]);
  });

  it('lists every account, newest first, a page at a time', async () => {
    const all = await search('');
    expect(all.items.map((a: { displayId: string }) => a.displayId)).toEqual([
      ...extra.map((a) => a.displayId).reverse(),
      'A-MINI01',
    ]);
    expect(all.nextCursor).toBeNull();

    const first = await search('?limit=2');
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBe(first.items[1].id);
    const second = await search(`?limit=2&cursor=${first.nextCursor}`);
    const third = await search(`?limit=2&cursor=${second.nextCursor}`);
    const paged = [...first.items, ...second.items, ...third.items];
    expect(paged).toEqual(all.items);
    expect(third.nextCursor).toBeNull();

    // A cursor and a search work together.
    const some = await search('?q=rivera&limit=1');
    expect(some.items.map((a: { displayId: string }) => a.displayId)).toEqual(['A-JR4TXM']);
    expect(some.nextCursor).toBeNull();
    const none = await search(`?q=rivera&cursor=${extra[0]?.id}`);
    expect(none.items).toEqual([]);
  });

  it('opens an account with its members, and audits it', async () => {
    const before = (await auditRows()).length;
    const jordan = extra[0]?.id ?? '';
    const res = await t.server.inject({ url: `/v1/admin/accounts/${jordan}`, headers: owner });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      id: jordan,
      displayId: 'A-JR4TXM',
      kind: 'default',
      createdAt: expect.any(String),
      timeZone: null,
      defaultLocale: null,
      members: [
        {
          userId: expect.any(String),
          name: 'Jordan Rivera',
          email: 'jordan.rivera@example.test',
          emailVerified: true,
          role: 'owner',
          isPrimary: true,
        },
        {
          userId: expect.any(String),
          name: 'Casey Rivera',
          email: 'casey@example.test',
          emailVerified: false,
          role: 'guardian',
          isPrimary: false,
        },
      ],
    });
    const rows = await auditRows();
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toEqual({
      action: 'identity.get_account',
      object_id: jordan,
      result: 'ok',
      actor_id: MINIMAL.owner.id,
    });

    // Searching is not a sensitive read; only opening an account is.
    await search('?q=rivera');
    expect(await auditRows()).toHaveLength(before + 1);
  });

  it('keeps everyone but the Owner out, and records the refused attempt', async () => {
    const before = (await auditRows()).length;
    for (const headers of [support, member, {}]) {
      const list = await t.server.inject({ url: '/v1/admin/accounts', headers });
      const open = await t.server.inject({
        url: `/v1/admin/accounts/${MINIMAL.account.id}`,
        headers,
      });
      const expected = Object.keys(headers).length ? 403 : 401;
      expect([list.statusCode, open.statusCode]).toEqual([expected, expected]);
    }
    const rows = (await auditRows()).slice(before);
    expect(rows.map((r) => r.result)).toEqual(['denied', 'denied', 'denied']);
    expect(rows.every((r) => r.action === 'identity.get_account')).toBe(true);
  });

  it('answers in the reader’s language when it fails', async () => {
    const forbidden = (
      await t.server.inject({ url: '/v1/admin/accounts', headers: support })
    ).json();
    expect(forbidden).toMatchObject({ code: 'forbidden', messageKey: 'core.errors.forbidden' });
    expect(t.app.i18n.t('en', forbidden.messageKey)).toBe("You don't have access to this.");
    expect(t.app.i18n.t('es', forbidden.messageKey)).toBe('No tienes acceso a esto.');

    const missing = await t.server.inject({
      url: `/v1/admin/accounts/${uuidv7()}`,
      headers: owner,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ code: 'not_found', messageKey: 'core.errors.notFound' });
    expect(t.app.i18n.t('es', missing.json().messageKey)).toBe('No lo encontramos.');

    const invalid = await t.server.inject({
      url: '/v1/admin/accounts?cursor=not-an-id',
      headers: { ...owner, 'accept-language': 'es' },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().code).toBe('validation_failed');
    expect(invalid.json().details.issues[0]).toMatchObject({ path: 'querystring/cursor' });
    expect(invalid.json().details.issues[0].message).toMatch(/inválid/i);
  });
});
