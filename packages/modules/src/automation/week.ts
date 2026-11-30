import type { DialRecords, WeekNumbers } from '@buffcore/contracts/automation';
import { BACKUP_KINDS } from '@buffcore/contracts/ops';
import type { T } from '@buffcore/i18n';
import { type Ctx, has } from '@buffcore/server';
import { AI_SQL } from '../ai/index.ts';
import { analyticsCounts } from '../analytics/index.ts';
import { ERRORS_SQL } from '../errors/index.ts';
import { countsBetween } from '../inbox/index.ts';
import { OPS_SQL } from '../ops/index.ts';
import { actionTitle } from '../rules/index.ts';
import { dialRecords } from './dials.ts';

/**
 * A week's numbers for the weekly summary (`summary.ts`): plain counts over the tables BuffCore
 * already keeps, for the seven UTC days before the summary is written. Never an ID or a name.
 */

const DAY_MS = 86_400_000;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The seven UTC days before `now`'s day: `start` is the first's midnight, `end` today's. */
export function lastWeek(now: Date) {
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const start = end - 7 * DAY_MS;
  return { from: day(start), to: day(end - DAY_MS), start: new Date(start), end: new Date(end) };
}
export type Week = ReturnType<typeof lastWeek>;

/** People active and live sessions, as Analytics counts them; null where the product keeps none. */
async function people(ctx: Ctx, week: Week) {
  if (!has(ctx.app, 'analytics')) return { activeUsers: null, sessions: null };
  // Analytics counts the 30 days up to a moment: up to the week's last instant, its last 7 are the week.
  const counts = await analyticsCounts(ctx, new Date(week.end.getTime() - 1));
  const sessions = counts.sessions?.daily.slice(-7).reduce((n, d) => n + d.value, 0) ?? null;
  return { activeUsers: counts.active.week, sessions };
}

/** The week's AI cost, new errors and backups. */
async function counts(ctx: Ctx, week: Week) {
  const span = [week.start, week.end];
  const [row] = await ctx.em.execute<Record<string, string | number>[]>(
    `select
       (select coalesce(sum(cost_micro_usd), 0) from ${AI_SQL.calls} c
         where at >= ? and at < ?) as ai_cost,
       (select count(*) from ${ERRORS_SQL.groups} g
         where first_seen_at >= ? and first_seen_at < ?) as new_errors,
       (select count(*) filter (where ok) from ${OPS_SQL.backups} b
         where kind = any(array[?]::text[]) and at >= ? and at < ?) as backups_ok,
       (select count(*) filter (where not ok) from ${OPS_SQL.backups} b
         where kind = any(array[?]::text[]) and at >= ? and at < ?) as backups_failed`,
    [...span, ...span, ...[[...BACKUP_KINDS], ...span], ...[[...BACKUP_KINDS], ...span]],
  );
  const n = (key: string) => Number(row?.[key] ?? 0);
  return {
    // The inbox's own counts: reports, flags and high flags in the week, and what waits now.
    ...(await countsBetween(ctx, week.start, week.end)),
    aiCostMicro: n('ai_cost'),
    newErrors: n('new_errors'),
    backups: { ok: n('backups_ok'), failed: n('backups_failed') },
  };
}

const none = (): DialRecords => ({ approved: 0, edited: 0, rejected: 0 });

/** What people did with each action's AI drafts in the week, by its key. */
export async function weekRecords(ctx: Ctx, week: Week): Promise<Map<string, DialRecords>> {
  // The records since the week began, less those since it ended.
  const [since, after] = await Promise.all([
    dialRecords(ctx, week.start),
    dialRecords(ctx, week.end),
  ]);
  const records = new Map<string, DialRecords>();
  for (const [action, all] of since) {
    const later = after.get(action) ?? none();
    const week = {
      approved: all.approved - later.approved,
      edited: all.edited - later.edited,
      rejected: all.rejected - later.rejected,
    };
    if (week.approved || week.edited || week.rejected) records.set(action, week);
  }
  return records;
}

/** Every count the summary reports for the week. */
export async function weekNumbers(
  ctx: Ctx,
  week: Week,
  records: ReadonlyMap<string, DialRecords>,
): Promise<WeekNumbers> {
  const drafts = none();
  for (const r of records.values()) {
    drafts.approved += r.approved;
    drafts.edited += r.edited;
    drafts.rejected += r.rejected;
  }
  return { ...(await people(ctx, week)), ...(await counts(ctx, week)), drafts };
}

/** The drafts' records by action, named in the page's language: the business's own words. */
export const recordsByTitle = (records: ReadonlyMap<string, DialRecords>, t: T) =>
  [...records].map(([action, r]) => ({ action: actionTitle(t, action), ...r }));
