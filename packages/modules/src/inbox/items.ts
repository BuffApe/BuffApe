import type { INBOX_STATUSES } from '@buffcore/contracts/inbox';
import type { InferEntity } from '@buffcore/db';
import type { Ctx } from '@buffcore/server';
import { InboxItem, ProblemReport } from './entities.ts';
import { REPORT } from './reports.ts';

/**
 * What other packages read and change on inbox items (the kernel contract, §6: only the inbox's
 * own service writes its rows). An item's `detail` belongs to the package that opened it; these
 * functions change it only as that package asks.
 */

export type InboxItemRow = InferEntity<typeof InboxItem>;
type Status = (typeof INBOX_STATUSES)[number];

/** One item, open or not (of `kind` when given); null when there is none. */
export function findItem(ctx: Pick<Ctx, 'em'>, id: string, kind?: string) {
  return ctx.em.findOne(InboxItem, { id, ...(kind ? { kind } : {}) });
}

/** One item by its display ID (what a job keeps of it), open or not; null when there is none. */
export function findItemByDisplayId(ctx: Pick<Ctx, 'em'>, displayId: string) {
  return ctx.em.findOne(InboxItem, { displayId });
}

/** The newest open item about `ref` (of `kind` when given); null when none is open. */
export function openItemAbout(ctx: Pick<Ctx, 'em'>, ref: string, kind?: string) {
  return ctx.em.findOne(
    InboxItem,
    { ref, status: 'open', ...(kind ? { kind } : {}) },
    { orderBy: { id: 'desc' } },
  );
}

/**
 * Close an open item (of `kind` when given), by `ctx.actor`, with how it ended and, when given, its
 * new detail and a person's note (kept marked sensitive). False when it wasn't open: someone else
 * closed it first.
 */
export async function closeItem(
  ctx: Pick<Ctx, 'em' | 'actor'>,
  id: string,
  close: { resolution: string; detail?: Record<string, unknown>; note?: string; kind?: string },
): Promise<boolean> {
  const closed = await ctx.em.nativeUpdate(
    InboxItem,
    { id, status: 'open', ...(close.kind ? { kind: close.kind } : {}) },
    {
      status: 'resolved',
      resolvedAt: new Date(),
      resolvedBy: ctx.actor?.id ?? 'system',
      resolution: close.resolution,
      ...(close.detail ? { detail: close.detail } : {}),
      ...(close.note !== undefined ? { decisionNote: close.note } : {}),
    },
  );
  return closed > 0;
}

/** Open a closed item again, as it was before (`detail`): the work it stood for didn't happen. */
export async function reopenItem(
  ctx: Pick<Ctx, 'em'>,
  id: string,
  detail: Record<string, unknown>,
  restore?: { decisionNote: string | null | undefined },
): Promise<void> {
  await ctx.em.nativeUpdate(
    InboxItem,
    { id },
    {
      status: 'open',
      resolvedAt: null,
      resolvedBy: null,
      resolution: null,
      detail,
      ...(restore ? { decisionNote: restore.decisionNote ?? null } : {}),
    },
  );
}

/**
 * Change keys of an item's detail (of `kind` when given): a value sets its key, `null` removes it.
 * One statement, so it never overwrites a key someone else changed meanwhile.
 */
export async function updateDetail(
  ctx: Pick<Ctx, 'em'>,
  id: string,
  changes: Readonly<Record<string, unknown>>,
  kind?: string,
): Promise<void> {
  const set = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== null));
  const drop = Object.keys(changes).filter((key) => changes[key] === null);
  await ctx.em.execute(
    `update inbox_items set detail = (detail || ?::jsonb)${' - ?'.repeat(drop.length)}
     where id = ?${kind ? ' and kind = ?' : ''}`,
    [JSON.stringify(set), ...drop, id, ...(kind ? [kind] : [])],
  );
}

/**
 * A page of one kind's items with a status, by ID after `cursor`: oldest first (a queue), or newest
 * first. One more than `limit` when there are more, for `pageOf`. With `detailAny`, only items
 * whose detail's list at `key` holds one of `values` (an approval's `approvers`).
 */
export function listItems(
  ctx: Pick<Ctx, 'em'>,
  query: {
    kind: string;
    status: Status;
    cursor?: string | undefined;
    limit: number;
    detailAny?: { key: string; values: readonly string[] };
  },
  order: 'oldest' | 'newest',
) {
  const after = query.cursor ? { id: { [order === 'newest' ? '$lt' : '$gt']: query.cursor } } : {};
  const any = query.detailAny;
  // `detail @> {"<key>": ["<value>"]}` for each value: jsonb containment, one of them enough.
  const holding = any
    ? { $or: any.values.map((value) => ({ detail: { $contains: { [any.key]: [value] } } })) }
    : {};
  if (any?.values.length === 0) return Promise.resolve([]);
  return ctx.em.find(
    InboxItem,
    { kind: query.kind, status: query.status, ...after, ...holding },
    { orderBy: { id: order === 'newest' ? 'desc' : 'asc' }, limit: query.limit + 1 },
  );
}

/**
 * How many items of `kind` closed since `since` with each of `resolutions`, by the value of one key
 * of their detail (e.g. `action`): `{ value → { resolution → count } }`.
 */
export async function countResolved(
  ctx: Pick<Ctx, 'em'>,
  query: { kind: string; by: string; since: Date; resolutions: readonly string[] },
): Promise<Map<string, Record<string, number>>> {
  const rows = await ctx.em.execute<{ value: string; resolution: string; n: number }[]>(
    `select detail->>? as value, resolution, count(*)::int as n from inbox_items
     where kind = ? and status = 'resolved' and resolved_at >= ? and resolution = any(array[?]::text[])
     group by 1, 2`,
    [query.by, query.kind, query.since, [...query.resolutions]],
  );
  const counts = new Map<string, Record<string, number>>();
  for (const { value, resolution, n } of rows) {
    counts.set(value, { ...counts.get(value), [resolution]: n });
  }
  return counts;
}

/**
 * What the inbox received in `[start, end)`: reports, flags (items with a severity: `safety`'s)
 * and high ones; and what waits now.
 */
export async function countsBetween(ctx: Pick<Ctx, 'em'>, start: Date, end: Date) {
  const span = [start, end];
  const [row] = await ctx.em.execute<Record<string, number>[]>(
    `select
       (select count(*)::int from problem_reports where created_at >= ? and created_at < ?) as reports,
       (select count(*)::int from inbox_items
         where severity is not null and created_at >= ? and created_at < ?) as flags,
       (select count(*)::int from inbox_items
         where severity = 'high' and created_at >= ? and created_at < ?) as high_flags,
       (select count(*)::int from inbox_items where status = 'open') as waiting`,
    [...span, ...span, ...span],
  );
  return {
    reports: row?.reports ?? 0,
    flags: row?.flags ?? 0,
    highFlags: row?.high_flags ?? 0,
    waiting: row?.waiting ?? 0,
  };
}

/** A report still open in Support, with what the person wrote; null when it's gone or closed. */
export async function openReport(ctx: Pick<Ctx, 'em'>, itemId: string) {
  const item = await ctx.em.findOne(InboxItem, { id: itemId, kind: REPORT, status: 'open' });
  return item && (await ctx.em.findOne(ProblemReport, { itemId }));
}
