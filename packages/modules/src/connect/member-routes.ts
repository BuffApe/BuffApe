import {
  approveMyAsk,
  createMyKey,
  declineMyAsk,
  listMyAiClients,
  listMyAsks,
  listMyKeys,
  type MemberAsk,
  revokeMyAiClient,
  revokeMyKey,
} from '@buffcore/contracts/connect';
import { type Actor, actionTitle, type Ctx, handle, has } from '@buffcore/server';
import { findItem, type InboxItemRow, inboxKinds, type OpenedItem } from '../inbox/index.ts';
import { ASK, notify } from '../notifications/index.ts';
import { type ApprovalDetail, approveOwn, declineOwn, OWN_ASK, ownAsks } from '../rules/index.ts';
import { listMemberClients, revokeMemberClient } from './member-clients.ts';
import {
  createMemberKey,
  listMemberKeys,
  memberKeyName,
  requireUserDoor,
  revokeMemberKey,
} from './member-keys.ts';
import { OAuthClient } from './oauth-entities.ts';

/**
 * The user door's routes (CONNECT.md): a member's own AI clients and keys in an account they
 * belong to, and the calls those asked first, which the member answers in the app. A held call
 * of theirs (the rules package's `OWN_ASK`) tells them in the app's notifications.
 */

/** Who asked, by name: the AI client's, or the key's. */
async function nameOf(ctx: Ctx, actor: Actor | undefined): Promise<string> {
  const id = actor?.credentialId ?? '';
  if (actor?.via === 'mcp') {
    return (await ctx.em.findOne(OAuthClient, { clientId: id }))?.name ?? '';
  }
  return (await memberKeyName(ctx, id)) ?? '';
}

async function toAsk(ctx: Ctx, item: InboxItemRow): Promise<MemberAsk> {
  const { action, actor } = item.detail as ApprovalDetail;
  return {
    id: item.id,
    displayId: item.displayId,
    action,
    title: actionTitle(ctx.t, action),
    by: await nameOf(ctx, actor),
    via: actor?.via === 'mcp' ? 'mcp' : 'api-key',
    accountId: item.accountId ?? null,
    createdAt: item.createdAt.toISOString(),
  };
}

/** A call of theirs just held for them: the member hears of it in the app. */
async function tellMember(ctx: Ctx, opened: OpenedItem): Promise<void> {
  const item = await findItem(ctx, opened.id, OWN_ASK);
  if (!item || !ctx.actor || !has(ctx.app, 'notifications')) return;
  const { action } = item.detail as ApprovalDetail;
  const by = await nameOf(ctx, ctx.actor);
  await notify(ctx, ASK, { kind: 'member', id: ctx.actor.id }, { by, action });
}

/** Opening one is an audited read: it holds the action's input. */
export const ownAskKind = inboxKinds.add({ [OWN_ASK]: { audited: true, opened: tellMember } });

export const memberRoutes = [
  handle(listMyAiClients, async ({ params }, ctx) => ({
    items: await listMemberClients(ctx, params.accountId),
  })),
  handle(revokeMyAiClient, async ({ params }, ctx) => {
    await revokeMemberClient(ctx, params.accountId, params.clientId);
    return { ok: true as const };
  }),
  handle(listMyKeys, async ({ params }, ctx) => ({
    items: await listMemberKeys(ctx, params.accountId),
  })),
  handle(createMyKey, ({ params, body }, ctx) => createMemberKey(ctx, params.accountId, body)),
  handle(revokeMyKey, async ({ params }, ctx) => {
    await revokeMemberKey(ctx, params.accountId, params.keyId);
    return { ok: true as const };
  }),
  handle(listMyAsks, async (_req, ctx) => {
    requireUserDoor(ctx);
    const rows = await ownAsks(ctx);
    return { items: await Promise.all(rows.map((row) => toAsk(ctx, row))) };
  }),
  handle(approveMyAsk, ({ params }, ctx) => {
    requireUserDoor(ctx);
    return approveOwn(ctx, params.itemId);
  }),
  handle(declineMyAsk, ({ params }, ctx) => {
    requireUserDoor(ctx);
    return declineOwn(ctx, params.itemId);
  }),
];
