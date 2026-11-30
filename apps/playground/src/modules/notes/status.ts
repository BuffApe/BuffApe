import { type CheckItem, STATUS_WINDOW_MINUTES } from '@buffcore/contracts/ops';
import { AI_SQL } from '@buffcore/modules/ai';
import { rate, statusChecks } from '@buffcore/modules/ops';
import type { Ctx } from '@buffcore/server';

/**
 * "AI purposes": one line per notes purpose called in the last 15 minutes (the title suggestion,
 * the tips), as purposes come and go with use. Its state is the share of calls that failed, its
 * value the calls, its age the newest call. One grouped query; calls that never reached a model
 * (switched off, capped, refused) say nothing about it. The example of a check answering a list.
 */
export async function purposeLines(ctx: Ctx): Promise<CheckItem[]> {
  const since = new Date(Date.now() - STATUS_WINDOW_MINUTES * 60_000);
  const rows = await ctx.em.execute<
    { purpose: string; calls: number; failed: number; last: Date | string }[]
  >(
    `select purpose, count(*)::int as calls,
            count(*) filter (where status in ('error', 'timeout'))::int as failed, max(at) as last
       from ${AI_SQL.calls} c
      where at >= ? and purpose like 'notes.%' and status not in ('killed', 'capped', 'refused')
      group by purpose`,
    [since],
  );
  return rows.map((r) => ({
    key: r.purpose,
    name: r.purpose,
    state: rate(r.calls, r.failed),
    value: ctx.t('notes.status.calls', { calls: r.calls, failed: r.failed }),
    lastSeenAt: new Date(r.last).toISOString(),
  }));
}

export const notesStatus = statusChecks.add({
  'notes.purposes': { name: 'notes.status.purposes', check: purposeLines },
});
