// AI › Usage and costs: what the AI log's calls added up to, over a period: today, this month, by
// day, purpose, class, provider and model, and each purpose's daily cap beside today's spend.
// Re-exported from `@buffcore/contracts/ai`.
import { z } from 'zod';
import { route } from '../route.ts';

/**
 * What a group of calls added up to. Every logged call counts, as in AI › Calls: one that never
 * reached a provider (switched off, over its cap, refused) counts as a call at no cost.
 */
export const UsageTotals = z.object({
  calls: z.number(),
  costMicroUsd: z.number(),
  tokensIn: z.number(),
  tokensOut: z.number(),
});
export type UsageTotals = z.infer<typeof UsageTotals>;

/** A purpose's daily cap (from its published profile) beside what it has spent today. */
export const UsageCap = z.object({
  purpose: z.string(),
  capMicroUsd: z.number(),
  spentTodayMicroUsd: z.number(),
});
export type UsageCap = z.infer<typeof UsageCap>;

export const AiUsage = z.object({
  /** Since today began: the same day the daily cap counts. */
  today: UsageTotals,
  /** Since the calendar month began. */
  thisMonth: UsageTotals,
  /** One entry per day of the period, oldest first and ending today; a day with no calls is zeros. */
  byDay: z.array(UsageTotals.extend({ day: z.iso.date() })),
  /** The period's calls by purpose, the biggest spend first, with the purpose's class now. */
  byPurpose: z.array(UsageTotals.extend({ purpose: z.string(), class: z.string() })),
  /** The same calls by class. A purpose no module declares any more is class `''`. */
  byClass: z.array(UsageTotals.extend({ class: z.string() })),
  byProvider: z.array(UsageTotals.extend({ provider: z.string() })),
  byModel: z.array(UsageTotals.extend({ provider: z.string(), model: z.string() })),
  /** Every purpose that has a daily cap, by purpose. */
  caps: z.array(UsageCap),
});
export type AiUsage = z.infer<typeof AiUsage>;

export const getAiUsage = route({
  method: 'GET',
  path: '/v1/admin/ai/usage',
  query: z.object({
    /** The period: today and the days before it. */
    days: z.coerce.number().int().min(1).max(90).default(30),
  }),
  response: AiUsage,
  roles: ['owner'],
  name: 'get_usage',
  mcp: true,
  description:
    "AI spend from the log: today and this month, then the last `days` days (default 30) by day, purpose, class, provider and model, each with calls, cost and tokens; and each purpose's daily cap beside today's spend.",
});
