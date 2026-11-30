import {
  AI_DRAFT,
  type Draft,
  type DraftRow,
  type DraftRule,
  getDraft,
  listDrafts,
} from '@buffcore/contracts/automation';
import type { INBOX_STATUSES } from '@buffcore/contracts/inbox';
import type { ActionRule } from '@buffcore/contracts/rules';
import type { T } from '@buffcore/i18n';
import { type Ctx, findRoute, handle, pageOf } from '@buffcore/server';
import { type InboxItemRow, listItems, updateDetail } from '../inbox/index.ts';
import {
  type ApprovalDetail,
  actionTitle,
  approvalItem,
  approvalOf,
  checkApprover,
  decidesFor,
  OWNERS,
} from '../rules/index.ts';

/**
 * AI drafts (AUTOMATION.md): the calls waiting for a person, which the `rules` package opens as
 * inbox items (`requestApproval`), as Automation › AI drafts lists them. A draft's `detail` is the
 * approval's, with the playbook rule an agent cites. Approving and rejecting are in `decisions.ts`.
 */

/** What an AI draft's inbox item holds in `detail`: the approval's, and the rule it cites. */
export type DraftDetail = ApprovalDetail & { rule?: DraftRule };

/** Add the playbook rule a waiting draft cites (the caller's, e.g. an agent's tool call). */
export async function citeRule(ctx: Ctx, itemId: string, rule: DraftRule): Promise<void> {
  await updateDetail(ctx, itemId, { rule }, AI_DRAFT);
}

/** The rule a call held before E5 waited under, as its approvers and edit say it. */
const heldBefore = ({ approvers, edit }: ReturnType<typeof approvalOf>): ActionRule => ({
  do: 'approve',
  ...(approvers && approvers.join() !== OWNERS.join() ? { approvers: [...approvers] } : {}),
  ...(edit ? { edit } : {}),
});

function rowOf(t: T, item: InboxItemRow): DraftRow {
  const detail = approvalOf(item);
  return {
    id: item.id,
    displayId: item.displayId,
    action: detail.action,
    title: actionTitle(t, detail.action),
    dial: detail.edit ? 'draft' : 'ask_first',
    heldBy: detail.heldBy ?? heldBefore(detail),
    caller: detail.caller,
    createdAt: item.createdAt.toISOString(),
    status: item.status,
    resolution: item.resolution ?? null,
    resolvedBy: item.resolvedBy ?? null,
    resolvedAt: item.resolvedAt?.toISOString() ?? null,
  };
}

/**
 * One draft in full, with what running it changes in its action's words (the route's
 * `describe`). Opening one whose action carries a sensitive kind writes an audit row first.
 */
export async function readDraft(ctx: Ctx, itemId: string): Promise<Draft> {
  const item = await approvalItem(ctx, itemId);
  // Only those who may decide it read it: an Owner, or a person its approvers name.
  checkApprover(ctx.actor, approvalOf(item).approvers ?? OWNERS);
  const detail = item.detail as DraftDetail;
  const found = findRoute(ctx.app, detail.action);
  // No module serves it now, so what it carries is unknown: record the read.
  const audited = !found || Boolean(found.route.carries?.length);
  if (audited) {
    await ctx.app.hooks.call('server.audit', ctx, {
      action: `automation.${getDraft.name}`,
      objectType: 'item',
      objectId: item.id,
      result: 'ok',
    });
  }
  const said = found?.describe
    ? await found.describe(detail.input as never, ctx)
    : { effects: [], undo: null };
  return {
    ...rowOf(ctx.t, item),
    rule: detail.rule ?? null,
    input: detail.input,
    ...(item.decisionNote ? { decisionNote: item.decisionNote } : {}),
    ...(detail.edited !== undefined ? { edited: detail.edited } : {}),
    effects: [...said.effects],
    undo: said.undo,
    audited,
  };
}

/**
 * The drafts this person may decide (an Owner every one, another operator those its approvers name
 * one of their roles in): waiting ones oldest first (the queue); finished ones newest first.
 * `cursor` is the last row's ID.
 */
export async function draftRows(
  ctx: Ctx,
  query: { status: (typeof INBOX_STATUSES)[number]; cursor?: string | undefined; limit: number },
): Promise<{ items: DraftRow[]; nextCursor: string | null }> {
  const order = query.status === 'resolved' ? 'newest' : 'oldest';
  const roles = decidesFor(ctx.actor);
  const mine = roles ? { detailAny: { key: 'approvers', values: roles } } : {};
  const rows = await listItems(ctx, { ...query, kind: AI_DRAFT, ...mine }, order);
  return pageOf(
    rows.map((r) => rowOf(ctx.t, r)),
    query.limit,
  );
}

export const draftRoutes = [
  handle(listDrafts, ({ query }, ctx) => draftRows(ctx, query)),
  handle(getDraft, ({ params }, ctx) => readDraft(ctx, params.itemId)),
];
