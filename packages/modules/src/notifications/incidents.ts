import type { OpsStatus } from '@buffcore/contracts/ops';
import { uuidv7 } from '@buffcore/db';
import type { IncidentWords } from '@buffcore/emails';
import {
  type App,
  type Ctx,
  HEARTBEAT_EXPIRES_MS,
  type JobDef,
  readBeats,
  redactText,
} from '@buffcore/server';
import { opsStatus, processNames } from '../ops/index.ts';
import { ALERT, listeners } from './alerts.ts';
import { notify } from './notify.ts';

/**
 * Incidents (BR4): a Status line that went down, degraded or stopped reporting, or an alert a
 * module raised. Every minute the alerts job reads Status (the same reader as its route) and
 * compares each line with its open incident. Only `down` pages: each operator with urgent alerts
 * on gets one email and one push when it opens and one more when it is healthy again, never
 * more while it stays down. Degraded and unknown spells go in the daily digest (`digest.ts`).
 * The processes that run jobs the API watches too (`watchJobProcesses`), since the alerts job
 * needs the worker; opening and closing are atomic, so whoever sees a change first tells it, once.
 */

type State = IncidentWords['state'];
const BAD: readonly string[] = ['down', 'degraded', 'unknown'] satisfies State[];

/** A line as alerts read it, whichever part of Status it comes from. */
export interface Line {
  key: string;
  /** A catalog key (BuffCore's own lines) or the module's words. */
  name: string;
  state: string;
  /** The screen that explains it; none: Operations › Status. */
  link: string | null;
}

/** An incident as stored, as a raw query reads it (times as text). */
export interface IncidentRow {
  key: string;
  name: string;
  state: State;
  started_at: string;
  recovered_at: string | null;
  link: string | null;
}

/** One of BuffCore's own lines: keyed by its part, named by the emails' catalog, explained by Status. */
const own = (part: string, id: string, state: string): Line => ({
  key: `status.${part}.${id}`,
  name: `emails.alerts.line.${id}`,
  state,
  link: null,
});

/** A traffic line (an AI provider, email, push) reads unknown when nothing was sent: no problem. */
const hadTraffic = (line: { state: string }) => line.state !== 'unknown';

/**
 * Every line the status reader returns, alike: BuffCore's own, and each module's line by its key
 * (`payments.events`), named "Module: Line", explained by its `screen`. A traffic line with no
 * traffic is left out, so it neither starts a spell nor ends one.
 */
export function linesOf(status: OpsStatus): Line[] {
  return [
    ...status.processes.map((p) => own('processes', p.name, p.state)),
    ...status.stores.map((s) => own('stores', s.key, s.state)),
    ...status.ai.filter(hadTraffic).map((a) => own('ai', a.provider, a.state)),
    ...status.channels.filter(hadTraffic).map((c) => own('channels', c.channel, c.state)),
    ...status.backups.map((b) => own('backups', b.kind, b.state)),
    // shortcut: a module's names come as Status reads them as the system (the product's first
    // language); naming them in each reader's language needs their catalog keys kept instead.
    ...status.modules.flatMap((m) =>
      m.lines.map((l) => ({
        key: l.key,
        name: `${m.name}: ${l.name}`,
        state: l.state,
        link: l.screen ?? null,
      })),
    ),
  ];
}

/** The console's Operations › Status, or a line's own screen, as a full URL. */
export function linkFor(app: App, link: string | null): string {
  const admin = app.env.APE_ADMIN_URL.replace(/\/+$/, '');
  if (!link) return `${admin}/operations/status`;
  return /^https?:\/\//.test(link) ? link : `${admin}/${link.replace(/^\/+/, '')}`;
}

export const wordsOf = (app: App, row: IncidentRow): IncidentWords => ({
  name: row.name,
  state: row.state,
  startedAt: new Date(row.started_at).toISOString(),
  recoveredAt: row.recovered_at ? new Date(row.recovered_at).toISOString() : null,
  link: linkFor(app, row.link),
});

/**
 * The urgent notice (or, recovered, its recovery notice) to each operator with urgent alerts on.
 * Sending waits for the send job, unless `direct` (the API's watch), a row per channel, so email
 * failing never stops push; a failure here is logged and never stops the caller.
 */
async function tell(ctx: Ctx, row: IncidentRow, direct: boolean): Promise<void> {
  try {
    const incident = wordsOf(ctx.app, row);
    for (const who of await listeners(ctx)) {
      if (!who.urgent) continue;
      const to = { kind: 'operator', id: who.userId } as const;
      const data = { incident, timeZone: who.timeZone, locale: who.locale };
      await notify(ctx, ALERT, to, data, { direct });
    }
  } catch (error) {
    const reason = redactText(error instanceof Error ? error.message : String(error));
    ctx.log.warn({ incident: { key: row.key }, reason }, 'alert not sent');
  }
}

/** Open an incident; one already open under the key (the partial unique index) changes nothing. */
async function open(
  ctx: Ctx,
  line: Line & { state: State },
  now: Date,
  direct = false,
): Promise<void> {
  const [row] = await ctx.em.execute<IncidentRow[]>(
    `insert into notification_incidents (id, key, name, state, started_at, link)
     values (?, ?, ?, ?, ?, ?)
     on conflict (key) where recovered_at is null do nothing returning *`,
    [uuidv7(), line.key, line.name, line.state, now, line.link],
  );
  if (row?.state === 'down') await tell(ctx, row, direct);
}

/** Close the open incident under a key; a down one that is healthy again tells once more. */
async function close(
  ctx: Ctx,
  key: string,
  now: Date,
  healthy: boolean,
  direct = false,
): Promise<void> {
  const [row] = await ctx.em.execute<IncidentRow[]>(
    `update notification_incidents set recovered_at = ?
     where key = ? and recovered_at is null returning *`,
    [now, key],
  );
  if (row?.state === 'down' && healthy) await tell(ctx, row, direct);
}

/**
 * Compare each line with its open incident. A line gone bad opens one; a degraded or unknown
 * spell that changes state gives way to a new one, while a down one stays until the line is
 * healthy; healthy (or off) closes it. A line Status didn't return this time (its store
 * unreadable, or a module's alert, which Status never lists) leaves its incident as it is.
 */
export async function checkLines(ctx: Ctx, status: OpsStatus, now = new Date()): Promise<void> {
  await compare(ctx, linesOf(status), now, false);
}

async function compare(ctx: Ctx, lines: Line[], now: Date, direct: boolean): Promise<void> {
  const rows = await ctx.em.execute<IncidentRow[]>(
    'select key, state from notification_incidents where recovered_at is null',
  );
  const openState = new Map(rows.map((r) => [r.key, r.state]));
  for (const line of lines) {
    const was = openState.get(line.key);
    if (line.state === 'healthy' || line.state === 'off') {
      if (was) await close(ctx, line.key, now, line.state === 'healthy', direct);
      continue;
    }
    if (!BAD.includes(line.state) || was === line.state || was === 'down') continue;
    if (was) await close(ctx, line.key, now, false, direct);
    await open(ctx, { ...line, state: line.state as State }, now, direct);
  }
}

export const ALERTS_JOB = 'notifications.alerts';

/** Every minute, Status's lines (the status route's reader) against the open incidents. */
export const alertsJob: JobDef = {
  name: ALERTS_JOB,
  every: '* * * * *',
  run: async (_payload, ctx) => checkLines(ctx, await opsStatus(ctx)),
};

/**
 * The API's watch, every minute (`server.everyMinute`): the declared processes whose beats say
 * they run jobs (the `worker`) against their open incidents, as the alerts job compares them. That
 * job and the send job need the worker, so here the notices go out at once, by email and push,
 * not through the queue. A clean stop (a deploy restarting it) is down only once its beat has
 * expired. Never throws into the API.
 */
export async function watchJobProcesses(app: App, now = new Date()): Promise<void> {
  try {
    const beats = await readBeats(app);
    const lines = processNames(app).flatMap((name) => {
      const beat = beats.get(name);
      if (!beat?.jobs) return [];
      const late = now.getTime() - Date.parse(beat.at) > HEARTBEAT_EXPIRES_MS;
      if (beat.stopped && !late) return [];
      return [own('processes', name, late ? 'down' : 'healthy')];
    });
    if (lines.length) await compare(app.ctx(), lines, now, true);
  } catch (error) {
    app.log.warn({ reason: redactText(String(error)) }, 'process watch');
  }
}

/**
 * A module's own alert, raised directly: an urgent incident until `clearIncident`. Its key is
 * the module's (`backups.offsite`); its name is a catalog key or words, holding nothing about a
 * person; its link is the screen that explains it (a console path), else Status. Raising it
 * again while it is open changes nothing.
 */
export async function raiseIncident(
  ctx: Ctx,
  incident: { key: string; name: string; link?: string },
): Promise<void> {
  const line = { key: incident.key, name: redactText(incident.name), link: incident.link ?? null };
  await open(ctx, { ...line, state: 'down' }, new Date());
}

/** Clear a module's alert: the recovery notice, once. Clearing one not open changes nothing. */
export async function clearIncident(ctx: Ctx, key: string): Promise<void> {
  await close(ctx, key, new Date(), true);
}
