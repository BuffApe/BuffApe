import { ANALYTICS_DAYS, type AnalyticsCounts, type DayValue } from '@buffcore/contracts/analytics';
import { type Ctx, has } from '@buffcore/server';
import { EVENTS_SQL } from '../events/index.ts';
import { REALTIME_SQL } from '../realtime/index.ts';
import { analyticsSettings } from './config.ts';

/**
 * Analytics' counts: plain queries over `events` and `rt_sessions`, by UTC day, over the last 30
 * days. A person is the profile an event is about (its subject), else its actor; only people count
 * (members, profiles, devices), never operators, agents or anonymous visitors. Counts only: no ID
 * leaves.
 */

const DAY_MS = 86_400_000;
const PEOPLE = ['member', 'profile', 'device'];

/** The UTC days counted, oldest first, ending with `now`'s day. */
export function analyticsDays(now: Date): string[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: ANALYTICS_DAYS }, (_, i) =>
    new Date(today - (ANALYTICS_DAYS - 1 - i) * DAY_MS).toISOString().slice(0, 10),
  );
}

/** Every day counted, with 0 where a query found nothing. */
const fill = (days: string[], rows: { day: string; value: number }[]): DayValue[] => {
  const found = new Map(rows.map((r) => [r.day, Number(r.value)]));
  return days.map((day) => ({ day, value: found.get(day) ?? 0 }));
};

// The activity events since `from`, each with its UTC day and its person.
const ACTS = `with acts as (
  select to_char(at at time zone 'UTC', 'YYYY-MM-DD') as day, at, locale,
    coalesce(case when subject_type = 'profile' then subject_id end,
      actor_kind || ':' || actor_id) as person
  from ${EVENTS_SQL.events} e
  where name = any(array[?]::text[]) and at >= ? and at <= ?
    and actor_kind = any(array[?]::text[]))`;

async function active(ctx: Ctx, activity: readonly string[], days: string[], now: Date) {
  const from = new Date(`${days[0]}T00:00:00Z`);
  const weekFrom = `${days[days.length - 7]}`;
  const args = [[...activity], from, now, PEOPLE];
  const [totals] = await ctx.em.execute<{ week: string; month: string }[]>(
    `${ACTS} select count(distinct person) filter (where day >= ?) as week,
       count(distinct person) as month from acts`,
    [...args, weekFrom],
  );
  const daily = await ctx.em.execute<{ day: string; value: number }[]>(
    `${ACTS} select day, count(distinct person)::int as value from acts group by day`,
    args,
  );
  const languages = await ctx.em.execute<{ locale: string; people: number }[]>(
    `${ACTS}, latest as (select distinct on (person) locale from acts order by person, at desc)
     select locale, count(*)::int as people from latest group by locale
     order by people desc, locale`,
    args,
  );
  const perDay = fill(days, daily);
  return {
    active: {
      day: perDay[perDay.length - 1]?.value ?? 0,
      week: Number(totals?.week ?? 0),
      month: Number(totals?.month ?? 0),
      daily: perDay,
    },
    languages,
  };
}

/** Live sessions started each day (previews left out), and the minutes of those that ended. */
async function sessions(ctx: Ctx, days: string[], now: Date) {
  const rows = await ctx.em.execute<{ day: string; count: number; seconds: number }[]>(
    `select to_char(started_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as count,
       coalesce(sum(extract(epoch from ended_at - started_at)), 0)::float8 as seconds
     from ${REALTIME_SQL.sessions} s
     where not preview and started_at >= ? and started_at <= ?
     group by day`,
    [new Date(`${days[0]}T00:00:00Z`), now],
  );
  const daily = fill(
    days,
    rows.map((r) => ({ day: r.day, value: r.count })),
  );
  const dailyMinutes = fill(
    days,
    rows.map((r) => ({ day: r.day, value: Math.round(Number(r.seconds) / 60) })),
  );
  const sum = (xs: DayValue[]) => xs.reduce((n, d) => n + d.value, 0);
  return { count: sum(daily), minutes: sum(dailyMinutes), daily, dailyMinutes };
}

/** The counts Analytics shows, as of `now`. Sessions are null without the `realtime` feature. */
export async function analyticsCounts(ctx: Ctx, now = new Date()): Promise<AnalyticsCounts> {
  const { activity } = analyticsSettings(ctx.app);
  const days = analyticsDays(now);
  const live = has(ctx.app, 'realtime');
  return {
    from: days[0] as string,
    to: days[days.length - 1] as string,
    activity: [...activity],
    ...(await active(ctx, activity, days, now)),
    sessions: live ? await sessions(ctx, days, now) : null,
  };
}
