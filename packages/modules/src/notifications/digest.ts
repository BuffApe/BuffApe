import { WORST_FIRST } from '@buffcore/contracts/ops';
import type { Ctx, JobDef } from '@buffcore/server';
import { DIGEST, type Listener, listeners } from './alerts.ts';
import { type IncidentRow, linkFor, wordsOf } from './incidents.ts';
import { notify } from './notify.ts';

/**
 * The daily digest (BR4): at 8:00 in each operator's time zone (their quiet hours', else UTC),
 * one email to each operator with the digest on, listing the day before's incidents: each open
 * at some time that day, recovered or not, the degraded and unknown spells too, one item per
 * line however often it flapped. A quiet day sends none. The job runs every 15 minutes, so every time zone's 8:00 falls on a tick, and sends to an
 * operator once a day: at the first tick from 8:00 that finds none sent to them yet today.
 */

export const DIGEST_JOB = 'notifications.digest';
export const DIGEST_HOUR = 8;
/** Incidents recovered longer ago than this are removed: no digest reads them any more. */
const KEEP_DAYS = 7;

/** The day (`YYYY-MM-DD`) and the hour at an instant in a time zone. */
function clock(at: Date, timeZone: string): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { day: `${part('year')}-${part('month')}-${part('day')}`, hour: Number(part('hour')) };
}

/** Whether this operator's digest already went today, by their newest digest in the log. */
async function sentToday(ctx: Ctx, who: Listener, today: string): Promise<boolean> {
  const [last] = await ctx.em.execute<{ at: string | null }[]>(
    'select max(created_at) as at from notifications where kind = ? and recipient_id = ?',
    [DIGEST, who.userId],
  );
  return last?.at ? clock(new Date(last.at), who.timeZone).day === today : false;
}

/**
 * A line's spells as one, so a line that flapped is one item: its first start, its last end (none
 * while one is still open) and its worst state. `rows` come in the order they started.
 */
function onePerLine(rows: readonly IncidentRow[]): IncidentRow[] {
  const byKey = new Map<string, IncidentRow>();
  for (const row of rows) {
    const was = byKey.get(row.key);
    if (!was) {
      byKey.set(row.key, row);
      continue;
    }
    const ends = [was.recovered_at, row.recovered_at];
    byKey.set(row.key, {
      ...was,
      state:
        WORST_FIRST.indexOf(row.state) < WORST_FIRST.indexOf(was.state) ? row.state : was.state,
      recovered_at: ends.includes(null)
        ? null
        : (ends as string[]).reduce((a, b) => (Date.parse(a) > Date.parse(b) ? a : b)),
    });
  }
  return [...byKey.values()];
}

/** One operator's digest at `now`, when it is due and the day before had any incident. */
async function digestFor(ctx: Ctx, who: Listener, recent: IncidentRow[], now: Date) {
  const { day: today, hour } = clock(now, who.timeZone);
  if (hour < DIGEST_HOUR || (await sentToday(ctx, who, today))) return;
  // At 8:00 a day ago is always yesterday, clocks changed or not.
  const day = clock(new Date(now.getTime() - 86_400_000), who.timeZone).day;
  const that = recent.filter(
    (i) =>
      clock(new Date(i.started_at), who.timeZone).day <= day &&
      (!i.recovered_at || clock(new Date(i.recovered_at), who.timeZone).day >= day),
  );
  if (that.length === 0) return;
  const incidents = onePerLine(that).map((i) => wordsOf(ctx.app, i));
  const data = { day, incidents, link: linkFor(ctx.app, null), timeZone: who.timeZone };
  await notify(ctx, DIGEST, { kind: 'operator', id: who.userId }, data);
}

/** Each due digest at `now`, then the incidents no digest will read again removed. */
export async function sendDigests(ctx: Ctx, now = new Date()): Promise<void> {
  const due = (await listeners(ctx)).filter((who) => who.digest);
  // Two days back holds the day before in every time zone.
  const recent = await ctx.em.execute<IncidentRow[]>(
    `select * from notification_incidents
      where started_at < ? and (recovered_at is null or recovered_at >= ?)
      order by started_at, key`,
    [now, new Date(now.getTime() - 2 * 86_400_000)],
  );
  for (const who of due) await digestFor(ctx, who, recent, now);
  await ctx.em.execute('delete from notification_incidents where recovered_at < ?', [
    new Date(now.getTime() - KEEP_DAYS * 86_400_000),
  ]);
}

export const digestJob: JobDef = {
  name: DIGEST_JOB,
  every: '*/15 * * * *',
  run: (_payload, ctx) => sendDigests(ctx),
};
