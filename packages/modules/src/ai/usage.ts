// AI › Usage and costs on the server: what the log's calls added up to (today, this month, and the
// last days by day, purpose, class, provider and model) and each purpose's daily cap beside
// today's spend. It sums `ai_calls` rows with the same columns as AI › Calls' totals.
import type { AiUsage, UsageCap, UsageTotals } from '@buffcore/contracts/ai';
import type { Ctx } from '@buffcore/server';
import { classOf, SUM_COLUMNS, type SumRow, toSums } from './calls.ts';
import { aiConfig } from './config.ts';
import { AiProfile } from './entities.ts';

/** When today began, as the database counts it: the day the daily cap counts (`cap-alert.ts`). */
const TODAY = "date_trunc('day', now())";

const ZERO: UsageTotals = { calls: 0, costMicroUsd: 0, tokensIn: 0, tokensOut: 0 };

const add = (a: UsageTotals, b: UsageTotals): UsageTotals => ({
  calls: a.calls + b.calls,
  costMicroUsd: a.costMicroUsd + b.costMicroUsd,
  tokensIn: a.tokensIn + b.tokensIn,
  tokensOut: a.tokensOut + b.tokensOut,
});

/** Rows summed by a key, the biggest spend first (equal spends in key order, so the list is steady). */
function group<R extends UsageTotals, K extends Record<string, string>>(
  rows: readonly R[],
  key: (row: R) => K,
): (K & UsageTotals)[] {
  const groups = new Map<string, K & UsageTotals>();
  for (const row of rows) {
    const k = key(row);
    const id = Object.values(k).join('\n');
    groups.set(id, { ...k, ...add(groups.get(id) ?? ZERO, row) });
  }
  return [...groups]
    .sort(
      ([ia, a], [ib, b]) =>
        b.costMicroUsd - a.costMicroUsd || b.calls - a.calls || (ia < ib ? -1 : 1),
    )
    .map(([, g]) => g);
}

type Spend = UsageTotals & { purpose: string; provider: string; model: string };

/** The last `days` days (today the last) by purpose, provider and model: the other lists fold this one. */
async function spendInPeriod(ctx: Ctx, days: number): Promise<Spend[]> {
  const rows = await ctx.em.execute<(SumRow & Omit<Spend, keyof UsageTotals>)[]>(
    `select c.purpose, c.provider, c.model, ${SUM_COLUMNS} from ai_calls c
     where c.at >= ${TODAY} - make_interval(days => ?)
     group by c.purpose, c.provider, c.model`,
    [days - 1],
  );
  return rows.map((r) => ({
    purpose: r.purpose,
    provider: r.provider,
    model: r.model,
    ...toSums(r),
  }));
}

/** One entry for each of the last `days` days, oldest first; a day with no calls is zeros. */
async function spendByDay(ctx: Ctx, days: number): Promise<AiUsage['byDay']> {
  const rows = await ctx.em.execute<(SumRow & { day: string })[]>(
    `select to_char(d, 'YYYY-MM-DD') as day, ${SUM_COLUMNS}
     from generate_series(${TODAY} - make_interval(days => ?), ${TODAY}, interval '1 day') d
     left join ai_calls c on c.at >= d and c.at < d + interval '1 day'
     group by d order by d`,
    [days - 1],
  );
  return rows.map((r) => ({ day: r.day, ...toSums(r) }));
}

/** Today's calls by purpose. */
async function spendToday(ctx: Ctx): Promise<(UsageTotals & { purpose: string })[]> {
  const rows = await ctx.em.execute<(SumRow & { purpose: string })[]>(
    `select c.purpose, ${SUM_COLUMNS} from ai_calls c where c.at >= ${TODAY} group by c.purpose`,
  );
  return rows.map((r) => ({ purpose: r.purpose, ...toSums(r) }));
}

async function spendThisMonth(ctx: Ctx): Promise<UsageTotals> {
  const [row] = await ctx.em.execute<SumRow[]>(
    `select ${SUM_COLUMNS} from ai_calls c where c.at >= date_trunc('month', now())`,
  );
  return toSums(row);
}

/**
 * Each declared purpose with a daily cap, by purpose, beside what it spent today. The cap is the
 * published profile's, or the starting profile's for a purpose that has not run yet.
 */
async function caps(ctx: Ctx, today: readonly (UsageTotals & { purpose: string })[]) {
  const spent = new Map(today.map((r) => [r.purpose, r.costMicroUsd]));
  const published = new Map(
    (await ctx.em.find(AiProfile, { state: 'published' })).map((p) => [p.purpose, p.limits]),
  );
  const starting = aiConfig(ctx.app).profiles;
  return ctx.app.modules
    .flatMap((m) => m.purposes ?? [])
    .flatMap((purpose): UsageCap[] => {
      const capMicroUsd = (published.get(purpose.key) ?? starting[purpose.key]?.limits)
        ?.dailyCapMicroUsd;
      return capMicroUsd === undefined
        ? []
        : [{ purpose: purpose.key, capMicroUsd, spentTodayMicroUsd: spent.get(purpose.key) ?? 0 }];
    })
    .sort((a, b) => (a.purpose < b.purpose ? -1 : 1));
}

/** Spend today, this month and over the last `days` days; an empty period is zeros and empty lists. */
export async function aiUsage(ctx: Ctx, days: number): Promise<AiUsage> {
  const spend = await spendInPeriod(ctx, days);
  const byPurpose = group(spend, (r) => ({
    purpose: r.purpose,
    class: classOf(ctx, r.purpose).name,
  }));
  const todayRows = await spendToday(ctx);
  return {
    today: todayRows.reduce<UsageTotals>(add, ZERO),
    thisMonth: await spendThisMonth(ctx),
    byDay: await spendByDay(ctx, days),
    byPurpose,
    byClass: group(byPurpose, (r) => ({ class: r.class })),
    byProvider: group(spend, (r) => ({ provider: r.provider })),
    byModel: group(spend, (r) => ({ provider: r.provider, model: r.model })),
    caps: await caps(ctx, todayRows),
  };
}
