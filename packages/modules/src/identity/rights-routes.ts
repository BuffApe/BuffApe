import { listRights, removeRole, saveRole, setRights } from '@buffcore/contracts/identity';
import { type Ctx, handle } from '@buffcore/server';
import { Account } from './entities.ts';
import * as rights from './rights-edit.ts';

/**
 * Rights in an account (W9): actions like any other. Changing them is an access change, so it
 * is a person's: never offered to machines or agents (CONNECT.md), only the list is. A call a rule
 * holds names the account by display ID in its draft, never a person.
 */

const displayIdOf = async (ctx: Ctx, accountId: string) =>
  (await ctx.em.findOne(Account, { id: accountId }))?.displayId ?? accountId;

export const rightsRoutes = [
  handle(listRights, async ({ params }, ctx) => rights.listRights(ctx, params.accountId)),
  handle(
    saveRole,
    async ({ params, body }, ctx) => {
      await rights.saveRole(ctx, params.accountId, params.role, body.actions);
      return { ok: true };
    },
    {
      describe: async ({ params, body }, ctx) => ({
        effects: [
          ctx.t('identity.effects.saveRole', {
            role: params.role,
            account: await displayIdOf(ctx, params.accountId),
            count: body.actions.length,
          }),
        ],
        undo: ctx.t('identity.undo.saveRole'),
      }),
    },
  ),
  handle(
    removeRole,
    async ({ params }, ctx) => {
      await rights.removeRole(ctx, params.accountId, params.role);
      return { ok: true };
    },
    {
      describe: async ({ params }, ctx) => ({
        effects: [
          ctx.t('identity.effects.removeRole', {
            role: params.role,
            account: await displayIdOf(ctx, params.accountId),
          }),
        ],
        undo: ctx.t('identity.undo.removeRole'),
      }),
    },
  ),
  handle(
    setRights,
    async ({ params, body }, ctx) => {
      await rights.setRights(ctx, params.accountId, params.userId, body);
      return { ok: true };
    },
    {
      describe: async ({ params, body }, ctx) => ({
        effects: [
          ctx.t('identity.effects.setRights', {
            role: body.role,
            account: await displayIdOf(ctx, params.accountId),
            count: body.rights.length,
          }),
        ],
        undo: ctx.t('identity.undo.setRights'),
      }),
    },
  ),
];
