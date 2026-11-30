import { z } from 'zod';
import { route } from '../route.ts';

/**
 * Analytics (the `analytics` feature, EVENTS_ANALYTICS.md): counts over the last 30 days, by UTC
 * day. Owner-only, offered to machines; counts only, never a person.
 */

/** How many days the counts cover, today (so far) included. */
export const ANALYTICS_DAYS = 30;

/** One calendar day (`YYYY-MM-DD`, UTC) and its number. */
export const DayValue = z.object({ day: z.iso.date(), value: z.number().int().nonnegative() });
export type DayValue = z.infer<typeof DayValue>;

const count = z.number().int().nonnegative();

export const AnalyticsCounts = z.object({
  /** The days counted, oldest first; `to` is today, so far. */
  from: z.iso.date(),
  to: z.iso.date(),
  /** The product's activity events that count a person as active (default `app_opened`). */
  activity: z.array(z.string()),
  /** People active today, in the last 7 days and in the last 30, and each day. */
  active: z.object({ day: count, week: count, month: count, daily: z.array(DayValue) }),
  /** Live sessions started over the days counted and their minutes (ended ones); null without `realtime`. */
  sessions: z
    .object({
      count,
      minutes: count,
      daily: z.array(DayValue),
      dailyMinutes: z.array(DayValue),
    })
    .nullable(),
  /** People active in the last 30 days by the language of their latest activity, most first. */
  languages: z.array(z.object({ locale: z.string(), people: count })),
});
export type AnalyticsCounts = z.infer<typeof AnalyticsCounts>;

export const getAnalyticsCounts = route({
  method: 'GET',
  path: '/v1/admin/analytics',
  response: AnalyticsCounts,
  roles: ['owner'],
  name: 'get_counts',
  mcp: true,
  description:
    "Usage counts over the last 30 days, by UTC day: people active today, this week and this month (from the product's activity events), live sessions and their minutes (null without realtime), and people by language. Counts only: no one is named.",
});
