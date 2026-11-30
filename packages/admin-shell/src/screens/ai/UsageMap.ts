// The usage route's answers as AI › Usage and costs shows them. The page reads the route three
// times: the last 30 days (today, this month, the bars and the caps), this month (the groups, so
// each share is of this month's spend) and today (each purpose's spend beside its cap). Plain
// functions.
import type { AiUsage } from '@buffcore/contracts/ai';
import type { PurposeToday, UsageGroup, UsageSummary } from './profile-types.ts';

/** The days the bars show. */
export const USAGE_DAYS = 30;

/** Days from the 1st to today, as the server counts today (its last day). */
export const daysThisMonth = (usage: AiUsage): number =>
  Number(usage.byDay.at(-1)?.day.slice(8, 10) ?? 1);

const totals = (g: Omit<UsageGroup, 'key' | 'provider'>) => ({
  calls: g.calls,
  tokensIn: g.tokensIn,
  tokensOut: g.tokensOut,
  costMicroUsd: g.costMicroUsd,
});

/** Every purpose with a cap or a call today: today's spend, and its cap if it has one. */
function purposesToday(period: AiUsage, today: AiUsage): PurposeToday[] {
  const caps = new Map(period.caps.map((c) => [c.purpose, c]));
  const spent = new Map(today.byPurpose.map((p) => [p.purpose, p.costMicroUsd]));
  const keys = [...new Set([...caps.keys(), ...spent.keys()])].sort();
  return keys.map((purpose) => {
    const cap = caps.get(purpose);
    return {
      purpose,
      todayMicroUsd: spent.get(purpose) ?? cap?.spentTodayMicroUsd ?? 0,
      dailyCapMicroUsd: cap?.capMicroUsd ?? null,
    };
  });
}

/** A class no module declares any more is `''`: shown as `none`. */
export function usageSummary(
  period: AiUsage,
  month: AiUsage,
  today: AiUsage,
  none: string,
): UsageSummary {
  return {
    today: { calls: period.today.calls, costMicroUsd: period.today.costMicroUsd },
    month: period.thisMonth,
    days: period.byDay.map((d) => ({ day: d.day, costMicroUsd: d.costMicroUsd })),
    groups: {
      purpose: month.byPurpose.map((g) => ({ key: g.purpose, ...totals(g) })),
      class: month.byClass.map((g) => ({ key: g.class || none, ...totals(g) })),
      provider: month.byProvider.map((g) => ({ key: g.provider, ...totals(g) })),
      model: month.byModel.map((g) => ({ key: g.model, provider: g.provider, ...totals(g) })),
    },
    purposes: purposesToday(period, today),
  };
}
