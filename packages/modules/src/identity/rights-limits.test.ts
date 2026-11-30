import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeAuth } from './auth.ts';
import { AccountMember } from './entities.ts';
import { identityModule } from './manifest.ts';
import { removeRole, saveRole, setRights } from './rights-edit.ts';
import { type MemberFixture, memberFixture } from './test/member-fixture.ts';
import { accountRoles, projects } from './test/projects.ts';

/**
 * Changing rights (BR47's second fix round): nobody gives or takes more than they hold. A person
 * holding more, or an Owner, is changed only by someone who holds it; the person whose own account
 * it is keeps their role unless they change it; a role changes only by someone holding what it
 * gives, before and after.
 */
describe('rights are changed only by someone who holds them', () => {
  let t: TestApp;
  let f: MemberFixture;
  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule({
          accountRoles: {
            ...accountRoles,
            manager: [
              'identity.invite_member',
              'identity.revoke_invite',
              'identity.remove_part_rights',
            ],
            keeper: ['identity.set_rights', 'projects.start_change'],
            shaper: ['identity.save_role', 'identity.remove_role', 'projects.start_change'],
          },
        }),
        projects,
      ],
    });
  });
  beforeEach(async () => {
    f = await memberFixture(t);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  const refused = { code: 'forbidden' };
  const nothing = { role: '', rights: [] };

  it('gives no more through set_rights than the caller holds, Owner only from an Owner', async () => {
    await f.rights(f.viewer, 'keeper', []);
    await f.rights(f.guest, 'builder', []);
    const keeper = await f.ctx(f.viewer);
    for (const input of [
      { role: 'owner', rights: [] },
      { role: 'viewer', rights: [] },
      { role: '', rights: [{ gives: 'projects.go_live', part: f.part }] },
    ]) {
      await expect(setRights(keeper, f.accountId, f.viewer, input)).rejects.toMatchObject(refused);
      await expect(setRights(keeper, f.accountId, f.guest, input)).rejects.toMatchObject(refused);
    }
    const builderThere = { role: '', rights: [{ gives: 'builder', part: f.part }] };
    await setRights(keeper, f.accountId, f.guest, builderThere);
    expect(await f.membership(f.guest)).toMatchObject(builderThere);
    await setRights(await f.ctx(), f.accountId, f.guest, { role: 'owner', rights: [] });
    expect(await f.membership(f.guest)).toMatchObject({ role: 'owner' });
  });

  it('takes nothing through set_rights the caller does not hold: an Owner only by an Owner', async () => {
    await f.rights(f.viewer, 'keeper', []);
    await f.rights(f.stranger, 'owner', []);
    await f.rights(f.guest, 'builder', []);
    const keeper = await f.ctx(f.viewer);
    // Another Owner, though not the last, and a part manager holding what the keeper doesn't.
    await expect(setRights(keeper, f.accountId, f.stranger, nothing)).rejects.toMatchObject(
      refused,
    );
    await expect(setRights(keeper, f.accountId, f.manager, nothing)).rejects.toMatchObject(refused);
    const http = await f.call('PUT', `/members/${f.stranger}/rights`, nothing, f.viewer);
    expect(http.statusCode).toBe(403);
    expect(await f.membership(f.stranger)).toMatchObject({ role: 'owner' });
    expect((await f.membership(f.manager))?.rights).toHaveLength(2);
    // Someone holding no more than the keeper: allowed; an Owner changes another Owner.
    await setRights(keeper, f.accountId, f.guest, nothing);
    expect(await f.membership(f.guest)).toMatchObject(nothing);
    await setRights(await f.ctx(), f.accountId, f.stranger, nothing);
    expect(await f.membership(f.stranger)).toMatchObject(nothing);
  });

  it('keeps the role of the person whose own account it is: only they change it', async () => {
    const own = { accountId: f.accountId, userId: f.owner };
    await t.app.orm.em.fork().nativeUpdate(AccountMember, own, { isPrimary: true });
    await f.rights(f.viewer, 'owner', []);
    const other = await f.ctx(f.viewer);
    for (const role of ['', 'viewer']) {
      await expect(
        setRights(other, f.accountId, f.owner, { role, rights: [] }),
      ).rejects.toMatchObject({ code: 'own_account' });
    }
    const http = await f.call('PUT', `/members/${f.owner}/rights`, nothing, f.viewer);
    expect(http.json()).toMatchObject({ code: 'own_account' });
    expect(await f.membership(f.owner)).toMatchObject({ role: 'owner', isPrimary: true });
    // Their single rights besides, another Owner may change; their role, they may.
    const extra = { role: 'owner', rights: [{ gives: 'builder', part: f.part }] };
    await setRights(other, f.accountId, f.owner, extra);
    expect(await f.membership(f.owner)).toMatchObject(extra);
    await setRights(await f.ctx(), f.accountId, f.owner, { role: 'viewer', rights: [] });
    expect(await f.membership(f.owner)).toMatchObject({ role: 'viewer' });
  });

  it('changes a role only when the caller holds what it gives, before and after', async () => {
    await f.rights(f.viewer, 'shaper', []);
    const shaper = await f.ctx(f.viewer);
    const owner = await f.ctx();
    const more = ['projects.start_change', 'projects.go_live'];
    // Adding an action they lack, or taking one away from a role's holders: refused.
    await expect(saveRole(shaper, f.accountId, 'builder', more)).rejects.toMatchObject(refused);
    await expect(saveRole(shaper, f.accountId, 'manager', [])).rejects.toMatchObject(refused);
    const http = await f.call('PUT', '/roles/builder', { actions: more }, f.viewer);
    expect(http.statusCode).toBe(403);
    // A role of their own with what they hold: allowed, and removed again.
    await saveRole(shaper, f.accountId, 'helper', ['projects.start_change']);
    await removeRole(shaper, f.accountId, 'helper');
    // An Owner widens a preset; undoing it takes away what the shaper lacks, so only the Owner.
    await saveRole(owner, f.accountId, 'builder', more);
    await expect(removeRole(shaper, f.accountId, 'builder')).rejects.toMatchObject(refused);
    await removeRole(owner, f.accountId, 'builder');
    const http2 = await f.call('GET', '/rights');
    expect(http2.json().roles).toContainEqual(
      expect.objectContaining({ key: 'builder', actions: ['projects.start_change'] }),
    );
  });
});
