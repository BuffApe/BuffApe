import * as contract from '@buffcore/contracts/identity';
import { handle, pageOf } from '@buffcore/server';
import * as invites from './account-invites.ts';
import * as members from './members.ts';
import {
  invitingPerson,
  requireInviteRight,
  requireRemovePartRight,
  requireRevokeInviteRight,
} from './membership-checks.ts';

export const memberRoutes = [
  handle(
    contract.inviteMember,
    ({ params, body }, ctx) => invites.inviteMember(ctx, params.accountId, body),
    {
      check: ({ body }, ctx) => void invitingPerson(ctx, body.link),
      checkScope: requireInviteRight,
    },
  ),
  handle(
    contract.resendInvite,
    ({ params, body }, ctx) => invites.resendInvite(ctx, params.accountId, params.inviteId, body),
    {
      check: ({ body }, ctx) => void invitingPerson(ctx, body.link),
      checkScope: requireRevokeInviteRight,
    },
  ),
  handle(
    contract.changeInvite,
    ({ params, body }, ctx) => invites.changeInvite(ctx, params.accountId, params.inviteId, body),
    { checkScope: requireRevokeInviteRight },
  ),
  handle(
    contract.listAccountInvites,
    async ({ params, query }, ctx) =>
      pageOf(
        await invites.listAccountInvites(
          ctx,
          params.accountId,
          query.partType && query.partId ? { type: query.partType, id: query.partId } : undefined,
          query,
        ),
        query.limit,
      ),
    { checkScope: requireInviteRight },
  ),
  handle(contract.acceptInvite, async ({ body }, ctx) => {
    await invites.acceptInvite(ctx, body.token);
    return { ok: true };
  }),
  handle(
    contract.revokeInvite,
    async ({ params }, ctx) => {
      await invites.revokeInvite(ctx, params.accountId, params.inviteId);
      return { ok: true };
    },
    { checkScope: requireRevokeInviteRight },
  ),
  handle(contract.leaveAccount, async ({ params }, ctx) => {
    await members.leaveAccount(ctx, params.accountId);
    return { ok: true };
  }),
  handle(contract.leavePart, async ({ params, body }, ctx) => {
    await members.leavePart(ctx, params.accountId, body.part);
    return { ok: true };
  }),
  handle(contract.removeMember, async ({ params }, ctx) => {
    await members.removeMember(ctx, params.accountId, params.userId);
    return { ok: true };
  }),
  handle(
    contract.removePartRights,
    async ({ params, body }, ctx) => {
      await members.removePartRights(ctx, params.accountId, params.userId, body.part);
      return { ok: true };
    },
    { checkScope: requireRemovePartRight },
  ),
];
