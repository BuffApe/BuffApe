import { FLAG_SEVERITIES, type FlagSeverity, type INBOX_STATUSES } from '@buffcore/contracts/inbox';
import type { InferEntity } from '@buffcore/db';
import type { Ctx } from '@buffcore/server';
import { InboxItem } from './entities.ts';

/**
 * Safety's order (PRIVACY_SECURITY.md#safety-flags): an item may carry a severity (`safety`'s
 * flags do), and this list puts the gravest first.
 */

export interface InboxFilters {
  kind?: string | undefined;
  status?: (typeof INBOX_STATUSES)[number] | undefined;
  accountId?: string | undefined;
  ref?: string | undefined;
  severity?: FlagSeverity | undefined;
}

/** A severity's rank, as `RANK` computes it: high 3, medium 2, low 1, none 0. */
const rankOf = (severity: FlagSeverity | null | undefined) =>
  severity ? FLAG_SEVERITIES.indexOf(severity) + 1 : 0;
const RANK = `coalesce(array_position(array[${FLAG_SEVERITIES.map((s) => `'${s}'`).join(', ')}], i.severity), 0)`;

const COLUMNS = {
  kind: 'kind',
  status: 'status',
  accountId: 'account_id',
  ref: 'ref',
  severity: 'severity',
} as const satisfies Record<keyof InboxFilters, string>;

/**
 * Highest severity first, then oldest (IDs are time-ordered). `cursor` is the last row's ID; the
 * page after it continues in the same order. Items without a severity come last.
 */
export async function listBySeverity(
  ctx: Ctx,
  filters: InboxFilters,
  cursor: string | undefined,
  limit: number,
): Promise<InferEntity<typeof InboxItem>[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  for (const [key, column] of Object.entries(COLUMNS)) {
    const value = filters[key as keyof InboxFilters];
    if (value === undefined) continue;
    where.push(`i.${column} = ?`);
    params.push(value);
  }
  if (cursor) {
    const after = await ctx.em.findOne(InboxItem, { id: cursor });
    if (!after) return [];
    where.push(`(${RANK} < ? or (${RANK} = ? and i.id > ?))`);
    params.push(rankOf(after.severity), rankOf(after.severity), cursor);
  }
  const rows = await ctx.em.execute<Record<string, unknown>[]>(
    `select i.* from inbox_items i ${where.length ? `where ${where.join(' and ')}` : ''}
     order by ${RANK} desc, i.id asc limit ?`,
    [...params, limit],
  );
  return rows.map((r) => ctx.em.map(InboxItem, r as never));
}
