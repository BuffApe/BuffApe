import { ok, route, zId } from '@buffcore/contracts';
import {
  Account,
  AccountMember,
  closeAuth,
  identityModule,
  parts,
  User,
} from '@buffcore/modules/identity';
import { defineModule, handle } from '@buffcore/server';
import { actAs, createTestApp } from '@buffcore/server/testing';
import { z } from 'zod';

const addItem = route({
  method: 'POST',
  path: '/v1/queue',
  response: ok,
  name: 'add_item',
  description: 'Add an item to the account queue.',
});
const inspectFolder = route({
  method: 'GET',
  path: '/v1/queue/folders/:folderId',
  params: z.object({ folderId: zId }),
  response: ok,
  part: { type: 'folder', param: 'folderId' },
  name: 'inspect_folder',
  description: 'Inspect a folder in the account queue.',
});

export async function startAccountApi() {
  const key = 'queue.add_item';
  const home = '01928c6e-0000-7000-8000-000000000001';
  const team = '01928c6e-0000-7000-8000-000000000002';
  const memberId = '01928c6e-0000-7000-8000-000000000003';
  const ownerId = '01928c6e-0000-7000-8000-000000000004';
  const folder = { type: 'folder', id: '01928c6e-0000-7000-8000-000000000005' };
  const queue = defineModule({
    key: 'queue',
    description: 'An account queue for testing product rights.',
    routes: [
      handle(addItem, async () => ({ ok: true })),
      handle(inspectFolder, async () => ({ ok: true })),
    ],
    contributes: [
      parts.add({
        folder: {
          description: 'A folder in the queue.',
          accountOf: async (_ctx, id) => (id === folder.id ? home : null),
        },
      }),
    ],
  });
  const t = await createTestApp({
    modules: [identityModule({ accountRoles: { builder: [key], viewer: [] } }), queue],
  });
  const close = async () => {
    try {
      await closeAuth(t.app);
    } finally {
      await t.close();
    }
  };
  try {
    const em = t.app.orm.em.fork();
    em.create(Account, { id: home, displayId: 'Home', kind: 'default' });
    const account = em.create(Account, { id: team, displayId: 'Team', kind: 'default' });
    for (const id of [memberId, ownerId]) {
      em.create(User, {
        id,
        name: 'Test Person',
        email: `${id}@example.test`,
        emailVerified: true,
      });
    }
    em.create(AccountMember, {
      accountId: home,
      userId: memberId,
      role: 'viewer',
      isPrimary: true,
    });
    em.create(AccountMember, { accountId: home, userId: ownerId, role: 'owner' });
    em.create(AccountMember, { accountId: team, userId: memberId, role: 'builder' });
    em.create(AccountMember, { accountId: team, userId: ownerId, role: 'owner' });
    await em.flush();

    const actor = actAs({ kind: 'member', id: memberId, accountIds: [home, team] });
    const owner = actAs({ kind: 'member', id: ownerId, accountIds: [home, team] });
    return {
      key,
      home,
      team,
      folder,
      close,
      addItem: (accountId: string) =>
        t.server.inject({
          method: 'POST',
          url: addItem.path,
          headers: { ...actor, 'x-account-id': accountId },
        }),
      get: (url: string, headers: Record<string, string>) =>
        t.server.inject({ url, headers: { ...headers, ...actor } }),
      getAsOwner: (url: string) => t.server.inject({ url, headers: owner }),
      inspectFolder: (id: string, asOwner: boolean) =>
        t.server.inject({
          url: inspectFolder.path.replace(':folderId', id),
          headers: asOwner ? owner : actor,
        }),
      revokeTeamGrant: async () => {
        account.roles = { builder: [] };
        await em.flush();
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
