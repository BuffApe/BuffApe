import { assignInboxItem, getInboxItem, listInbox } from '@buffcore/contracts/inbox';
import { APPROVAL } from '@buffcore/contracts/rules';
import type { InferEntity } from '@buffcore/db';
import { AppError, actionTitle, type Ctx, handle, pageOf } from '@buffcore/server';
import { InboxItem } from './entities.ts';
import { inboxKinds } from './kinds.ts';
import { replyRoutes } from './reply.ts';
import { REPORT, reportOfItem, reportRoutes } from './reports.ts';
import { assignItem } from './service.ts';
import { listBySeverity } from './severity.ts';

type Item = InferEntity<typeof InboxItem>;

/**
 * Opening an item of one of these kinds is an audited read, and the answer says so: a report, a
 * waiting call (it holds the action's input, which can carry a person's details), and a kind a
 * package adds as `audited` (`safety`'s flags).
 */
const audited = (ctx: Ctx, kind: string) =>
  kind === REPORT ||
  kind === APPROVAL ||
  Boolean(
    inboxKinds.entries(ctx.app).get(kind)?.audited ||
      inboxKinds.entries(ctx.app).get(kind)?.conversation,
  );

/** The kinds whose subject is an action's title: `rules`' approvals and own asks. */
const ASKS = new Set<string>([APPROVAL, 'own_ask']);

/**
 * The subject in the reader's language: an ask's is its action's title, read now; any other is
 * shown as stored (a person's or a report's own words).
 */
function subjectOf(ctx: Ctx, r: Item): string {
  const action = (r.detail as { action?: unknown } | null)?.action;
  return ASKS.has(r.kind) && typeof action === 'string' ? actionTitle(ctx.t, action) : r.subject;
}

const row = (ctx: Ctx, r: Item) => ({
  id: r.id,
  displayId: r.displayId,
  kind: r.kind,
  subject: subjectOf(ctx, r),
  priority: r.priority,
  ...(r.severity ? { severity: r.severity } : {}),
  status: r.status,
  assigneeId: r.assigneeId ?? null,
  ref: r.ref,
  accountId: r.accountId ?? null,
  profileId: r.profileId ?? null,
  createdAt: r.createdAt.toISOString(),
  resolvedAt: r.resolvedAt?.toISOString() ?? null,
  resolvedBy: r.resolvedBy ?? null,
  resolution: r.resolution ?? null,
});

/** One item in full, with the report it is; opening an audited kind writes its audit row first. */
async function readItem(ctx: Ctx, itemId: string) {
  const item = await ctx.em.findOne(InboxItem, { id: itemId });
  if (!item) throw new AppError('not_found');
  const isAudited = audited(ctx, item.kind);
  if (isAudited)
    await ctx.app.hooks.call('server.audit', ctx, {
      action: `inbox.${getInboxItem.name}`,
      objectType: 'item',
      objectId: item.id,
      result: 'ok',
    });
  const report = await reportOfItem(ctx, item);
  const conversation = inboxKinds.entries(ctx.app).get(item.kind)?.conversation;
  return {
    ...row(ctx, item),
    detail: item.detail,
    ...(item.decisionNote ? { note: item.decisionNote } : {}),
    audited: isAudited,
    ...(report ? { report } : {}),
    ...(conversation ? { conversation: { messages: await conversation.messages(ctx, item) } } : {}),
  };
}

export const routes = [
  handle(listInbox, async ({ query }, ctx) => {
    const { cursor, limit, order, ...filters } = query;
    const where = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined));
    const rows =
      order === 'severity'
        ? await listBySeverity(ctx, filters, cursor, limit + 1)
        : await ctx.em.find(
            InboxItem,
            { ...where, ...(cursor ? { id: { $lt: cursor } } : {}) },
            { orderBy: { id: 'desc' }, limit: limit + 1 },
          );
    return pageOf(
      rows.map((r) => row(ctx, r)),
      limit,
    );
  }),

  handle(getInboxItem, ({ params }, ctx) => readItem(ctx, params.itemId)),

  handle(assignInboxItem, async ({ params, body }, ctx) => {
    await assignItem(ctx, params.itemId, body.assigneeId);
    return { ok: true };
  }),

  ...reportRoutes,
  ...replyRoutes,
];
