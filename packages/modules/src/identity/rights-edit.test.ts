// An account's owner reads who can do what, changes the account's roles, and sets each member's
// role and single rights (W9). What doesn't hold in the account is refused. Made-up IDs only.
import type { RouteDef } from '@buffcore/contracts';
import { uuidv7 } from '@buffcore/db';
import type { Actor, Describe } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { inboxModule } from '../inbox/manifest.ts';
import rules from '../rules/manifest.ts';
import { closeAuth } from './auth.ts';
import { Account, AccountMember, User } from './entities.ts';
import { identityModule } from './manifest.ts';
import { lockAccount } from './membership-checks.ts';
import { removeRole, saveRole } from './rights-edit.ts';
import { rightsRoutes } from './rights-routes.ts';
import { accountRoles, PROJECTS, projects } from './test/projects.ts';

const TEAM = uuidv7();
const OTHER = uuidv7();
const [P1, PX] = [uuidv7(), uuidv7()];
PROJECTS.set(P1, TEAM).set(PX, OTHER);
const [OWNER, BEN, SAM, STRANGER] = [uuidv7(), uuidv7(), uuidv7(), uuidv7()];
const as = (id: string) => actAs({ kind: 'member', id, accountIds: [TEAM] } satisfies Actor);

describe('editing rights in an account', () => {
  let t: TestApp;
  const call = (method: 'GET' | 'PUT' | 'DELETE', url: string, payload?: object, who = OWNER) =>
    t.server.inject({ method, url, headers: as(who), ...(payload ? { payload } : {}) });
  const role = (key: string) => `/v1/accounts/${TEAM}/roles/${key}`;
  const rightsOf = (userId: string) => `/v1/accounts/${TEAM}/members/${userId}/rights`;
  const goLive = (who: string) =>
    t.server.inject({ method: 'POST', url: `/v1/projects/${P1}/go-live`, headers: as(who) });

  beforeAll(async () => {
    t = await createTestApp({
      modules: [identityModule({ accountRoles }), inboxModule(), rules, projects],
    });
    const em = t.app.orm.em.fork();
    em.create(Account, { id: TEAM, displayId: 'A-TEAM02', kind: 'default' });
    em.create(Account, { id: OTHER, displayId: 'A-ELSE02', kind: 'default' });
    const names = { [OWNER]: 'Olga Owner', [BEN]: 'Ben Builder', [SAM]: 'Sam Viewer' };
    for (const [id, name] of Object.entries(names)) {
      const at = new Date();
      em.create(User, {
        id,
        name,
        email: `${id}@example.test`,
        emailVerified: true,
        createdAt: at,
        updatedAt: at,
      });
    }
    em.create(AccountMember, { accountId: TEAM, userId: OWNER, role: 'owner' });
    em.create(AccountMember, { accountId: TEAM, userId: BEN, role: 'builder' });
    em.create(AccountMember, { accountId: TEAM, userId: SAM, role: 'viewer' });
    await em.flush();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  const actions = [
    'identity.list_rights',
    'identity.save_role',
    'identity.remove_role',
    'identity.set_rights',
    'identity.invite_member',
    'identity.revoke_invite',
    'identity.remove_part_rights',
    'identity.list_part_offers',
    'projects.go_live',
    'projects.start_change',
  ];

  it('lists the actions by title, the roles in force, each member’s rights by name, the parts', async () => {
    const listed = await call('GET', `/v1/accounts/${TEAM}/rights`);
    expect(listed.json()).toEqual({
      actions: [
        { key: 'identity.list_rights', title: 'See who can do what' },
        { key: 'identity.save_role', title: 'Change a role' },
        { key: 'identity.remove_role', title: 'Remove a role' },
        { key: 'identity.set_rights', title: 'Change a person’s rights' },
        { key: 'identity.invite_member', title: 'Invite a person' },
        { key: 'identity.revoke_invite', title: 'Revoke an invitation' },
        { key: 'identity.remove_part_rights', title: 'Remove rights on a part' },
        { key: 'identity.list_part_offers', title: 'See pending part offers' },
        // A package without titles shows its keys.
        { key: 'projects.go_live', title: 'projects.go_live' },
        { key: 'projects.start_change', title: 'projects.start_change' },
      ],
      roles: [
        { key: 'owner', actions, preset: true, edited: false },
        { key: 'builder', actions: ['projects.start_change'], preset: true, edited: false },
        { key: 'viewer', actions: ['identity.list_rights'], preset: true, edited: false },
      ],
      people: [
        { userId: OWNER, name: 'Olga Owner', role: 'owner', rights: [] },
        { userId: BEN, name: 'Ben Builder', role: 'builder', rights: [] },
        { userId: SAM, name: 'Sam Viewer', role: 'viewer', rights: [] },
      ],
      // Only this account's projects, as their package lists them.
      parts: [{ type: 'project', id: P1, title: `Project ${P1.slice(-4)}` }],
    });
    // A viewer may read it (their preset gives it); a builder may not.
    expect((await call('GET', `/v1/accounts/${TEAM}/rights`, undefined, SAM)).statusCode).toBe(200);
    expect((await call('GET', `/v1/accounts/${TEAM}/rights`, undefined, BEN)).statusCode).toBe(403);
  });

  it('says in GET /v1/me what each person holds on the account itself', async () => {
    const can = async (who: string) => (await call('GET', '/v1/me', undefined, who)).json();
    expect((await can(OWNER)).accounts).toEqual([
      expect.objectContaining({ id: TEAM, role: 'owner', can: actions }),
    ]);
    expect((await can(BEN)).accounts[0].can).toEqual(['projects.start_change']);
    expect((await can(SAM)).accounts[0].can).toEqual(['identity.list_rights']);
  });

  it('changes a preset for this account, and resets it', async () => {
    expect((await goLive(BEN)).statusCode).toBe(403);
    const saved = await call('PUT', role('builder'), {
      actions: ['projects.start_change', 'projects.go_live', 'projects.go_live'],
    });
    expect(saved.json()).toEqual({ ok: true });
    expect((await goLive(BEN)).statusCode).toBe(200);
    const listed = (await call('GET', `/v1/accounts/${TEAM}/rights`)).json();
    expect(listed.roles[1]).toEqual({
      key: 'builder',
      actions: ['projects.start_change', 'projects.go_live'],
      preset: true,
      edited: true,
    });
    expect((await call('DELETE', role('builder'))).json()).toEqual({ ok: true });
    expect((await goLive(BEN)).statusCode).toBe(403);
    expect((await call('DELETE', role('builder'))).statusCode).toBe(404);
  });

  it('keeps both concurrent role saves, even when both callers have already read the account', async () => {
    const contexts = [
      t.app.ctx({ actor: { kind: 'member', id: OWNER, accountIds: [TEAM] } }),
      t.app.ctx({ actor: { kind: 'member', id: OWNER, accountIds: [TEAM] } }),
    ] as const;
    await Promise.all(contexts.map((ctx) => ctx.em.findOneOrFail(Account, TEAM)));
    await Promise.all([
      saveRole(contexts[0], TEAM, 'first', ['projects.start_change']),
      saveRole(contexts[1], TEAM, 'second', ['projects.go_live']),
    ]);
    expect((await t.app.orm.em.fork().findOneOrFail(Account, TEAM)).roles).toMatchObject({
      first: ['projects.start_change'],
      second: ['projects.go_live'],
    });
    await call('DELETE', role('first'));
    await call('DELETE', role('second'));
  });

  it('keeps a concurrent role save when removing a role', async () => {
    await call('PUT', role('first'), { actions: ['projects.start_change'] });
    const actor = { kind: 'member' as const, id: OWNER, accountIds: [TEAM] };
    const holder = t.app.ctx({ actor });
    const remover = t.app.ctx({ actor });
    let removing = Promise.resolve();
    await holder.em.transactional(async (em) => {
      const tx = { ...holder, em };
      await lockAccount(tx, TEAM);
      const [connection] = await em.execute<{ pid: number }[]>('select pg_backend_pid() as pid');
      removing = removeRole(remover, TEAM, 'first');
      void removing.catch(() => undefined);
      // Wait for the remover to reach the held row, then save before releasing it. Without a
      // lock before reading, its stale JSON overwrites this save when its UPDATE unblocks.
      await vi.waitFor(
        async () => {
          const [waiting] = await t.app.orm.em
            .fork()
            .execute<{ blocked: number }[]>(
              'select count(*)::int as blocked from pg_stat_activity where ? = any(pg_blocking_pids(pid)) and datname = current_database()',
              [connection?.pid],
            );
          expect(waiting?.blocked).toBe(1);
        },
        { timeout: 5_000, interval: 20 },
      );
      await saveRole(tx, TEAM, 'second', ['projects.go_live']);
    });
    await removing;
    expect((await t.app.orm.em.fork().findOneOrFail(Account, TEAM)).roles).toEqual({
      second: ['projects.go_live'],
    });
    await call('DELETE', role('second'));
  });

  it('keeps Owner as it is, and refuses an action no right gives', async () => {
    const owner = await call('PUT', role('owner'), { actions: [] });
    expect(owner.json()).toMatchObject({ code: 'owner_role_fixed' });
    expect((await call('DELETE', role('owner'))).json()).toMatchObject({
      code: 'owner_role_fixed',
    });
    const unknown = await call('PUT', role('builder'), { actions: ['identity.get_me', 'x.y'] });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().details).toEqual({ unknownActions: ['identity.get_me', 'x.y'] });
  });

  it('makes a role of the account’s own, kept while someone holds it', async () => {
    expect(
      (await call('PUT', role('launcher'), { actions: ['projects.go_live'] })).statusCode,
    ).toBe(200);
    const given = await call('PUT', rightsOf(SAM), {
      role: 'viewer',
      rights: [{ gives: 'launcher' }],
    });
    expect(given.json()).toEqual({ ok: true });
    expect((await goLive(SAM)).statusCode).toBe(200);
    expect((await call('DELETE', role('launcher'))).json()).toMatchObject({ code: 'role_in_use' });
    await call('PUT', rightsOf(SAM), { role: 'viewer', rights: [] });
    expect((await call('DELETE', role('launcher'))).json()).toEqual({ ok: true });
    expect((await goLive(SAM)).statusCode).toBe(403);
  });

  it('refuses rights that don’t hold here, naming what', async () => {
    const set = (rights: object[], who = BEN, asRole = 'builder') =>
      call('PUT', rightsOf(who), { role: asRole, rights });
    const unknown = await set([{ gives: 'auditor' }, { gives: 'projects.go_live' }], BEN, 'boss');
    expect(unknown.json().details).toEqual({ unknown: ['boss', 'auditor'] });
    const elsewhere = await set([
      { gives: 'projects.go_live', part: { type: 'project', id: PX } },
      { gives: 'projects.go_live', part: { type: 'shelf', id: P1 } },
      { gives: 'projects.go_live', part: { type: 'project', id: uuidv7() } },
    ]);
    expect(elsewhere.json().details).toEqual({
      parts: [
        { type: 'project', id: PX },
        { type: 'shelf', id: P1 },
        expect.objectContaining({ type: 'project' }),
      ],
    });
    expect((await set([], STRANGER)).statusCode).toBe(404);
  });

  it('gives the same right once, and keeps one Owner', async () => {
    const right = { gives: 'projects.go_live', part: { type: 'project', id: P1 } };
    await call('PUT', rightsOf(BEN), { role: 'builder', rights: [right, right] });
    const listed = (await call('GET', `/v1/accounts/${TEAM}/rights`)).json();
    expect(listed.people[1]).toEqual({
      userId: BEN,
      name: 'Ben Builder',
      role: 'builder',
      rights: [right],
    });
    const last = await call('PUT', rightsOf(OWNER), { role: 'builder', rights: [] });
    expect(last.json()).toMatchObject({ code: 'account_owner_needed' });
    // With a second Owner, the first may step down.
    await call('PUT', rightsOf(BEN), { role: 'owner', rights: [] });
    expect((await call('PUT', rightsOf(OWNER), { role: 'viewer', rights: [] })).statusCode).toBe(
      200,
    );
    expect((await call('PUT', rightsOf(SAM), { role: 'viewer', rights: [] })).statusCode).toBe(403);
  });

  it('says what each change does, for a call that waits: the account by display ID', async () => {
    const ctx = t.app.ctx({ actor: null });
    const describe = (name: string) =>
      rightsRoutes.find((r) => r.route.name === name)?.describe as Describe<RouteDef>;
    const params = { accountId: TEAM, role: 'builder', userId: BEN };
    const req = (body: unknown) => ({ params, query: {}, body }) as never;
    expect(await describe('save_role')(req({ actions: ['projects.go_live'] }), ctx)).toEqual({
      effects: ['Role builder in account A-TEAM02 gives 1 action.'],
      undo: 'Change the role back, or reset it.',
    });
    expect((await describe('remove_role')(req(undefined), ctx)).effects).toEqual([
      'Role builder in account A-TEAM02 goes back to the product’s, or goes if it is the account’s own.',
    ]);
    const set = await describe('set_rights')(req({ role: 'viewer', rights: [] }), ctx);
    expect(set.effects).toEqual([
      'A member of account A-TEAM02 holds the role viewer, with no other rights.',
    ]);
  });
});
