import { ok, route } from '@buffcore/contracts';
import { inviteMember, Me } from '@buffcore/contracts/identity';
import { uuidv7 } from '@buffcore/db';
import { can, defineModule, handle, type Subject } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { inboxModule } from '../inbox/manifest.ts';
import rules from '../rules/manifest.ts';
import { closeAuth } from './auth.ts';
import { AccountMember } from './entities.ts';
import { identityModule } from './manifest.ts';
import { type MemberFixture, memberFixture } from './test/member-fixture.ts';
import { accountRoles, projects } from './test/projects.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const addItem = route({
  method: 'POST',
  path: '/v1/queue',
  name: 'add_item',
  action: { risk: 'low' },
  response: ok,
  description: 'Add an item to the account queue.',
  closedBecause: 'A person adds items here.',
});
const restricted = route({
  ...addItem,
  path: '/v1/queue/restricted',
  name: 'restricted',
  roles: ['owner'],
});
const unlisted = route({ ...addItem, path: '/v1/queue/unlisted', name: 'unlisted' });
const queue = defineModule({
  key: 'queue',
  description: 'An account queue for testing product rights.',
  routes: [
    handle(addItem, async () => ({ ok: true })),
    handle(restricted, async () => ({ ok: true })),
    handle(unlisted, async () => ({ ok: true })),
  ],
});

type Account = Me['accounts'][number];
const hint = (account: Account | undefined, key: string, part?: Subject) => {
  const effective = account?.effectiveCan;
  return part
    ? (effective?.parts.some(
        (grant) =>
          grant.part.type === part.type && grant.part.id === part.id && grant.can.includes(key),
      ) ?? false)
    : (effective?.account.includes(key) ?? false);
};

describe('GET /v1/me product rights', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule({
          accountRoles: {
            ...accountRoles,
            builder: [
              ...accountRoles.builder,
              'queue.add_item',
              'queue.unavailable',
              'queue.restricted',
            ],
            manager: ['identity.invite_member', 'identity.list_rights'],
          },
        }),
        inboxModule(),
        rules,
        projects,
        queue,
      ],
    });
  });

  afterAll(async () => {
    if (t) await closeAuth(t.app);
    await t?.close();
  });

  async function withTeam(f: MemberFixture) {
    const em = t.app.orm.em.fork();
    em.create(AccountMember, { accountId: f.otherId, userId: f.owner, role: 'owner' });
    em.create(AccountMember, { accountId: f.otherId, userId: f.viewer, role: 'viewer' });
    await em.flush();
  }

  async function readHints(headers: ReturnType<typeof actAs>, part?: Subject) {
    const query = part ? { partType: part.type, partId: part.id } : undefined;
    const me = await t.server.inject({ url: '/v1/me', headers, query });
    expect(me.statusCode, me.body).toBe(200);
    const { accounts } = Me.parse(me.json());
    return (id: string) => accounts.find((account) => account.id === id);
  }

  it('matches the invitation route for an account Owner and a Viewer', async () => {
    const f = await memberFixture(t);
    for (const [user, status] of [
      [f.viewer, 403],
      [f.owner, 200],
    ] as const) {
      const headers = actAs(await f.actor(user));
      const account = (await readHints(headers))(f.accountId);
      const result = await t.server.inject({
        method: 'POST',
        url: inviteMember.path.replace(':accountId', f.accountId),
        headers,
        payload: f.input({ role: 'viewer', scope: undefined }),
      });
      expect(result.statusCode, result.body).toBe(status);
      expect(hint(account, 'identity.invite_member')).toBe(result.statusCode === 200);
    }
  });

  it('matches a declared action absent from the presets on the default and secondary accounts', async () => {
    const f = await memberFixture(t);
    await withTeam(f);
    const headers = actAs(await f.actor(f.viewer));
    const account = await readHints(headers);
    const key = 'queue.unlisted';
    for (const [id, selection, status] of [
      [f.accountId, {}, 200],
      [f.otherId, { 'x-account-id': f.otherId }, 403],
    ] as const) {
      expect(account(id)?.can).not.toContain(key);
      const result = await t.server.inject({
        method: 'POST',
        url: unlisted.path,
        headers: { ...headers, ...selection },
      });
      expect(result.statusCode, result.body).toBe(status);
      expect(hint(account(id), key)).toBe(result.statusCode === 200);
    }
  });

  it('matches the same implicit route on the default and secondary accounts without a grant', async () => {
    const f = await memberFixture(t);
    await withTeam(f);
    const headers = actAs(await f.actor(f.viewer));
    const account = await readHints(headers);
    const key = 'queue.add_item';
    for (const [id, selection, status] of [
      [f.accountId, {}, 200],
      [f.accountId, { 'x-account-id': f.accountId }, 200],
      [f.otherId, { 'x-account-id': f.otherId }, 403],
    ] as const) {
      expect(account(id)?.can).not.toContain(key);
      const result = await t.server.inject({
        method: 'POST',
        url: addItem.path,
        headers: { ...headers, ...selection },
      });
      expect(result.statusCode, result.body).toBe(status);
      expect(hint(account(id), key)).toBe(result.statusCode === 200);
    }
    expect(account(f.accountId)?.effectiveCan?.account).not.toContain('queue.unavailable');
  });

  it('matches the operator-role gate even when an account Builder holds the grant', async () => {
    const f = await memberFixture(t);
    await f.rights(f.viewer, 'builder', []);
    const key = 'queue.restricted';
    for (const [overrides, status] of [
      [{ kind: 'member' }, 403],
      [{ kind: 'operator', roles: ['owner'] }, 200],
    ] as const) {
      const headers = actAs(
        await f.actor(f.viewer, {
          ...overrides,
          roles: [...('roles' in overrides ? overrides.roles : [])],
        }),
      );
      const account = (await readHints(headers))(f.accountId);
      expect(account?.can).toContain(key);
      expect(account?.effectiveCan).toBeDefined();
      const result = await t.server.inject({ method: 'POST', url: restricted.path, headers });
      expect(result.statusCode, result.body).toBe(status);
      expect(hint(account, key)).toBe(result.statusCode === 200);
    }
  });

  it('matches the part route on each project and refuses a note scope', async () => {
    const f = await memberFixture(t);
    await withTeam(f);
    await f.rights(f.viewer, 'builder', []);
    const headers = actAs(await f.actor(f.viewer));
    const account = await readHints(headers);
    const key = 'projects.start_change';
    expect(account(f.accountId)?.can).toContain(key);
    const note = { type: 'note', id: uuidv7() };
    for (const [id, part, status] of [
      [f.accountId, f.part, 200],
      [f.accountId, f.otherPart, 200],
      [f.accountId, note, 403],
      [f.otherId, f.elsewhere, 403],
    ] as const) {
      const result = await t.server.inject({
        method: 'POST',
        url: `/v1/projects/${part.id}/changes`,
        headers,
      });
      expect(result.statusCode, result.body).toBe(status);
      const scoped = await readHints(headers, part);
      expect(hint(scoped(id), key, part)).toBe(result.statusCode === 200);
    }
    expect(await can(await f.ctx(f.viewer), key, { ...f.part, type: note.type })).toBe(false);
    expect(hint(account(f.accountId), key, { ...f.part, type: note.type })).toBe(false);
  });

  it('reports the rights held in each account, including product presets', async () => {
    const f = await memberFixture(t);
    await withTeam(f);
    await f.rights(f.viewer, 'builder', [
      { gives: 'projects.go_live', part: f.part },
      { gives: 'builder', part: f.part },
    ]);

    const actor = await f.actor(f.viewer);
    const headers = actAs(actor);
    const me = await t.server.inject({ url: '/v1/me', headers });
    expect(me.statusCode, me.body).toBe(200);
    const { accounts } = Me.parse(me.json());
    expect(accounts).toEqual([
      expect.objectContaining({
        id: f.accountId,
        can: ['projects.start_change', 'queue.add_item', 'queue.restricted'],
        partRights: [{ part: f.part, can: ['projects.go_live'] }],
      }),
      expect.objectContaining({ id: f.otherId, can: ['identity.list_rights'] }),
    ]);
    expect(accounts.find(({ id }) => id === f.otherId)?.partRights).toBeUndefined();
    const ctx = await f.ctx(f.viewer);
    expect(await can(ctx, 'projects.start_change', f.otherPart)).toBe(true);
    expect(await can(ctx, 'projects.start_change', f.elsewhere)).toBe(false);
    expect(await can(ctx, 'queue.add_item')).toBe(true);
    expect(await can(await f.ctx(f.viewer, { actingAccountId: f.otherId }), 'queue.add_item')).toBe(
      false,
    );
    for (const [project, status] of [
      [f.part, 200],
      [f.otherPart, 403],
      [f.elsewhere, 403],
    ] as const) {
      expect(
        (
          await t.server.inject({
            method: 'POST',
            url: `/v1/projects/${project.id}/go-live`,
            headers,
          })
        ).statusCode,
      ).toBe(status);
    }
  });

  it('reports a part-only preset on its current project and omits stale or out-of-scope rights', async () => {
    const f = await memberFixture(t);
    await f.rights(f.manager, '', [
      { gives: 'builder', part: f.part },
      { gives: 'manager', part: f.part },
      { gives: 'projects.go_live', part: f.elsewhere },
      { gives: 'projects.go_live', part: { type: 'project', id: uuidv7() } },
    ]);
    const headers = actAs(await f.actor(f.manager));
    const me = await t.server.inject({ url: '/v1/me', headers });
    expect(me.statusCode, me.body).toBe(200);
    expect(Me.parse(me.json()).accounts).toEqual([
      expect.objectContaining({
        id: f.accountId,
        role: '',
        can: [],
        partRights: [{ part: f.part, can: ['identity.invite_member', 'projects.start_change'] }],
      }),
    ]);
    const ctx = await f.ctx(f.manager);
    expect(await can(ctx, 'projects.start_change', f.part)).toBe(true);
    expect(await can(ctx, 'projects.start_change', f.otherPart)).toBe(false);
    expect(await can(ctx, 'projects.go_live', f.elsewhere)).toBe(false);
    expect(await can(ctx, 'identity.list_rights', { type: 'account', id: f.accountId })).toBe(
      false,
    );
  });
});
