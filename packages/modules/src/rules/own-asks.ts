import {
  type Actor,
  AppError,
  type ApprovalRun,
  type Ctx,
  findRoute,
  forbidden,
  notFound,
  runAction,
  throughDoor,
} from '@buffcore/server';
import { closeItem, findItem, type InboxItemRow, listItems, reopenItem } from '../inbox/index.ts';
import { ACTION_UNAVAILABLE, APPROVAL_CLOSED, type ApprovalDetail, OWN_ASK } from './approvals.ts';
import { checkRequester } from './requester.ts';

/**
 * A member's own asks (the user door, AUTOMATION.md): a call their AI client or key made that
 * waits for them (`REQUESTER`). Only that member answers it, in the app: approving checks who
 * asked is still there (BC-D23) and still in the account, then runs it once, as them through the
 * client or key, the audit naming them as its approver too; declining closes it. As with any
 * approval, the item closes before the action runs, and opens again if it fails.
 */

/** The member answering, signed in in the app: never through a door, nor a preview. */
function answerer(ctx: Ctx): Actor {
  const actor = ctx.actor;
  if (actor?.kind !== 'member' || throughDoor(actor) || actor.preview) throw forbidden();
  return actor;
}

/** The member's open asks, oldest first. */
export async function ownAsks(ctx: Ctx, limit = 50): Promise<InboxItemRow[]> {
  const me = answerer(ctx);
  const query = { kind: OWN_ASK, status: 'open' as const, limit };
  const rows = await listItems(
    ctx,
    { ...query, detailAny: { key: 'askedBy', values: [me.id] } },
    'oldest',
  );
  return rows.slice(0, limit);
}

/** One of the member's open asks; `not_found` for anyone else's, so nothing says it exists. */
async function openAsk(ctx: Ctx, itemId: string) {
  const me = answerer(ctx);
  const item = await findItem(ctx, itemId, OWN_ASK);
  const detail = item?.detail as ApprovalDetail | undefined;
  const asker = detail?.actor;
  if (!item || !detail || asker?.kind !== 'member' || asker.id !== me.id) throw notFound();
  if (item.status !== 'open') throw new AppError(APPROVAL_CLOSED);
  return { item, detail, asker, me };
}

/** Approve one of the member's asks: it runs once, as they asked it, through the client or key. */
export async function approveOwn(ctx: Ctx, itemId: string): Promise<{ resolution: 'approved' }> {
  const { item, detail, asker, me } = await openAsk(ctx, itemId);
  const found = findRoute(ctx.app, detail.action);
  if (!found) throw new AppError(ACTION_UNAVAILABLE, { action: detail.action });
  // Who asked is still there, with an account role in the account it acted in (`requester_gone`).
  await checkRequester(ctx, asker);
  const closed = await closeItem(ctx, item.id, { resolution: 'approved', kind: OWN_ASK });
  if (!closed) throw new AppError(APPROVAL_CLOSED);
  const approval: ApprovalRun = { itemId: item.id, action: found.key, approvedBy: me.id };
  try {
    await runAction({ ...ctx, actor: asker, approval }, found.key, detail.input);
  } catch (error) {
    await reopenItem(ctx, item.id, item.detail);
    throw error;
  }
  return { resolution: 'approved' };
}

/** Decline one of the member's asks: it never runs. */
export async function declineOwn(ctx: Ctx, itemId: string): Promise<{ resolution: 'rejected' }> {
  const { item } = await openAsk(ctx, itemId);
  const closed = await closeItem(ctx, item.id, { resolution: 'rejected', kind: OWN_ASK });
  if (!closed) throw new AppError(APPROVAL_CLOSED);
  return { resolution: 'rejected' };
}
