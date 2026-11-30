import { isContainer } from '@buffcore/config';
import {
  BACKUP_KINDS,
  BACKUP_LATE_HOURS,
  type BackupKind,
  type BackupStatus,
  type ChannelStatus,
  DEGRADED_AT,
  getStatus,
  type OpsStatus,
  type ProcessStatus,
  type ProviderStatus,
  STATUS_WINDOW_MINUTES,
  type StoreStatus,
} from '@buffcore/contracts/ops';
import { type App, type Ctx, handle, hookPoint, isAlive, readBeats } from '@buffcore/server';
import { moduleLines } from './checks.ts';
import { OpsBackup, OpsService } from './entities.ts';
import { declaredServices } from './services.ts';

/**
 * Operations › Status (`GET /v1/admin/ops/status`, the Overview's status): what each part of the
 * product is doing now, read when asked. The rule is honesty: a part nothing tells us about is
 * `unknown`, never `healthy`. Processes read their heartbeats (`@buffcore/server`'s
 * `heartbeat.ts`); AI providers read `ai_calls`, and email and push the delivery log
 * (`notifications`), over the last 15 minutes; backups read their runs in `ops_backups`; modules'
 * and extensions' own lines run their checks (`checks.ts`).
 */

/** From counts in the window: nothing is unknown, 20% failed is degraded, all failed is down. */
export function rate(total: number, failed: number): 'healthy' | 'degraded' | 'down' | 'unknown' {
  if (total === 0) return 'unknown';
  if (failed >= total) return 'down';
  return failed / total >= DEGRADED_AT ? 'degraded' : 'healthy';
}

/**
 * The API, then the product's declared Node processes (e.g. `worker`), which beat. A container
 * doesn't: Docker checks its health (`ape dev`, `ape deploy`), which the API can't read.
 */
export const processNames = (app: Pick<App, 'product'>): string[] => [
  ...new Set([
    'api',
    ...(app.product.processes ?? []).filter((p) => !isContainer(p)).map((p) => p.name),
  ]),
];

async function processLines(app: App, now: Date): Promise<ProcessStatus[]> {
  const beats = await readBeats(app).catch(() => undefined);
  return processNames(app).map((name) => {
    const beat = beats?.get(name);
    if (!beat) return { name, state: 'unknown', lastSeenAt: null, release: null };
    return {
      name,
      state: isAlive(beat, now.getTime()) ? 'healthy' : 'down',
      lastSeenAt: new Date(beat.at).toISOString(),
      release: beat.release,
    };
  });
}

async function storeLines(app: App): Promise<StoreStatus[]> {
  const check = (fn: () => Promise<unknown>) =>
    fn().then(
      () => 'healthy' as const,
      () => 'down' as const,
    );
  return [
    { key: 'database', state: await check(() => app.orm.em.fork().execute('select 1')) },
    { key: 'redis', state: await check(() => app.redis.ping()) },
  ];
}

const iso = (value: Date | string | null | undefined) =>
  value ? new Date(value).toISOString() : null;

/** Messages and failures per channel in the window, as the package that sends them counts them. */
export type ChannelCounts = Map<string, { messages: number; failed: number }>;

/**
 * What other packages tell Status, each about its own rows: the AI providers (`ai` answers) and
 * the channels' messages (`notifications` answers). A package that isn't composed tells nothing.
 */
export const providerStatus = hookPoint<(app: App, since: Date) => Promise<ProviderStatus[]>>(
  'ops.providers',
  'all',
);
export const channelCounts = hookPoint<(app: App, since: Date) => Promise<ChannelCounts>>(
  'ops.channelCounts',
  'first',
);

async function providerLines(app: App, since: Date): Promise<ProviderStatus[]> {
  return (await providerStatus.call(app, app, since)).flat();
}

async function deliveries(app: App, since: Date): Promise<ChannelCounts> {
  return (await channelCounts.call(app, app, since)) ?? new Map();
}

/**
 * A line per message channel a service is declared for (sign-in and inbound mail send none: their
 * providers' status is in Admin › Services). None on is `off`. Otherwise the messages decide; with none in the
 * window, a failed last test is `down`, else `unknown`.
 */
async function channelLines(app: App, since: Date): Promise<ChannelStatus[]> {
  const declared = declaredServices(app);
  const channels = [...new Set(declared.map((s) => s.def.channel))].filter(
    (c): c is ChannelStatus['channel'] => c === 'email' || c === 'push',
  );
  if (channels.length === 0) return [];
  const keys = declared.map((s) => s.key);
  const rows = await app.orm.em.fork().find(OpsService, { key: { $in: keys } });
  const counts = await deliveries(app, since);
  return channels.map((channel) => {
    const mine = declared.filter((s) => s.def.channel === channel).map((s) => s.key);
    const on = rows.filter((r) => r.enabled && mine.includes(r.key));
    const tested = on
      .filter((r) => r.testedAt && r.testOk !== null)
      .sort((a, b) => Number(b.testedAt) - Number(a.testedAt))[0];
    const lastTest = tested
      ? { at: iso(tested.testedAt) as string, ok: Boolean(tested.testOk) }
      : null;
    const { messages, failed } = counts.get(channel) ?? { messages: 0, failed: 0 };
    let state: ChannelStatus['state'] = rate(messages, failed);
    if (on.length === 0) state = 'off';
    else if (state === 'unknown' && lastTest && !lastTest.ok) state = 'down';
    return { channel, state, services: on.map((r) => r.key), messages, failed, lastTest };
  });
}

/**
 * The last backup and the last restore test (`backups.ts` writes a row per run): none is unknown,
 * a failed last run is down, one that worked but is late (`BACKUP_LATE_HOURS`) is degraded.
 */
async function backupLines(app: App, now: Date): Promise<BackupStatus[]> {
  const newest = (kind: BackupKind, okOnly = false) =>
    app.orm.em
      .fork()
      .findOne(OpsBackup, { kind, ...(okOnly ? { ok: true } : {}) }, { orderBy: { at: 'desc' } });
  return Promise.all(
    BACKUP_KINDS.map(async (kind) => {
      const last = await newest(kind);
      const lastOk = last?.ok ? last : await newest(kind, true);
      let state: BackupStatus['state'] = 'unknown';
      if (last && !last.ok) state = 'down';
      else if (last) {
        const late = now.getTime() - last.at.getTime() > BACKUP_LATE_HOURS[kind] * 3_600_000;
        state = late ? 'degraded' : 'healthy';
      }
      return {
        kind,
        state,
        lastRunAt: iso(last?.at),
        lastOkAt: iso(lastOk?.at),
        reason: last?.ok === false ? (last.reason ?? null) : null,
      };
    }),
  );
}

/** A part that can't be read (its store is down) shows as unknown, or not at all: never as healthy. */
const orNone = <T>(lines: Promise<T[]>) => lines.catch((): T[] => []);

/**
 * Every line, read now: the route, the MCP tool `get_status` and the screen read this, and so can
 * a job. Without a request's context (`{ app }`), modules' lines are in the product's first language.
 */
export async function opsStatus(ctx: Pick<Ctx, 'app'> | Ctx, now = new Date()): Promise<OpsStatus> {
  const { app } = ctx;
  const since = new Date(now.getTime() - STATUS_WINDOW_MINUTES * 60_000);
  const [processes, stores, ai, channels, backups, modules] = await Promise.all([
    processLines(app, now),
    storeLines(app),
    orNone(providerLines(app, since)),
    orNone(channelLines(app, since)),
    orNone(backupLines(app, now)),
    orNone(moduleLines('t' in ctx ? ctx : app.ctx())),
  ]);
  return {
    checkedAt: now.toISOString(),
    windowMinutes: STATUS_WINDOW_MINUTES,
    processes,
    stores,
    ai,
    channels,
    backups,
    modules,
  };
}

export const statusRoute = handle(getStatus, async (_req, ctx) => opsStatus(ctx));
