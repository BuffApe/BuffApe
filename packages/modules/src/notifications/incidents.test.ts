// Operator alerts (BR4): each operator who can see Status (Owners) chooses urgent alerts (on by
// default) and the daily digest (off by default). A Status line going down sends each with urgent
// on one email and one push, nothing more while it stays down, and one more when it is healthy
// again; degraded and unknown don't page but go in the digest, sent at 8:00 in the operator's
// time zone, and never on a quiet day. Modules raise and clear their own. The API watches the
// processes that run jobs and tells their changes itself, since the alerts job needs the worker.
// Made-up people only.
import { defineProduct } from '@buffcore/config';
import type { CheckResult, OpsStatus } from '@buffcore/contracts/ops';
import { uuidv7 } from '@buffcore/db';
import {
  defineModule,
  HEARTBEAT_EXPIRES_MS,
  heartbeatKey,
  type OutgoingPush,
  type PushOutcome,
} from '@buffcore/server';
import {
  actAs,
  createTestApp,
  drainJobs,
  queuedJobs,
  type TestApp,
} from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { Operator, User } from '../identity/entities.ts';
import { buffcoreModules } from '../index.ts';
import { statusChecks } from '../ops/index.ts';
import { sendDigests } from './digest.ts';
import {
  alertsJob,
  checkLines,
  clearIncident,
  linesOf,
  raiseIncident,
  watchJobProcesses,
} from './incidents.ts';
import { sendPush } from './index.ts';

const product = defineProduct({
  name: 'test',
  buffcore: '0.7.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
  processes: [{ name: 'worker', entry: 'src/worker.ts' }],
});

/** Ari and Bea are Owners (Bea reads Spanish); Dee is support, who can't see Status. */
const ARI = { id: uuidv7(), email: 'ari@example.test' };
const BEA = { id: uuidv7(), email: 'bea@example.test' };
const DEE = { id: uuidv7(), email: 'dee@example.test' };
const CONSOLE = 'https://console.example.test';

const pushes: OutgoingPush[] = [];
const services = { mailFails: false };
/** What the test module's Status line, its queue, answers now. */
const queue: CheckResult = { state: 'healthy' };

/** Test-only: email that may fail, push that remembers, and a Status line of its own. */
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers: email that may fail, push that remembers, a Status line.',
  hooks: {
    'server.sendMail': async () => {
      if (services.mailFails) throw new Error('Refused by the made-up mail service');
      return null;
    },
  },
  contributes: [
    sendPush.add(async (_ctx, message): Promise<PushOutcome> => {
      pushes.push(message);
      return { status: 'sent' };
    }),
    statusChecks.add({
      'testing.queue': { name: 'Queue', check: async () => queue, screen: '/ext/queue' },
    }),
  ],
});

type Lines = Partial<Record<'api' | 'worker' | 'email' | 'backup', string>>;

/** Status with every built-in line healthy but those given. */
function status(lines: Lines = {}, extra: object = {}): OpsStatus {
  const at = new Date().toISOString();
  const proc = (name: 'api' | 'worker') => ({
    name,
    state: lines[name] ?? 'healthy',
    lastSeenAt: at,
    release: null,
  });
  return {
    checkedAt: at,
    windowMinutes: 15,
    processes: [proc('api'), proc('worker')],
    stores: [
      { key: 'database', state: 'healthy' },
      { key: 'redis', state: 'healthy' },
    ],
    ai: [],
    channels: [
      {
        channel: 'email',
        state: lines.email ?? 'healthy',
        services: ['resend'],
        messages: 3,
        failed: 0,
        lastTest: null,
      },
    ],
    backups: [
      {
        kind: 'backup',
        state: lines.backup ?? 'healthy',
        lastRunAt: at,
        lastOkAt: at,
        reason: null,
      },
    ],
    modules: [],
    ...extra,
  } as OpsStatus;
}

describe('operator alerts', () => {
  let t: TestApp;
  const ctx = () => t.app.ctx();
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const as = (who: { id: string }, roles = ['owner']) =>
    actAs({ kind: 'operator', id: who.id, roles });
  const setAlerts = (who: { id: string }, body: object) =>
    t.server.inject({
      method: 'PATCH',
      url: '/v1/admin/notifications/alerts',
      headers: as(who),
      payload: body,
    });
  /** Who got an email, and its subject. */
  const emails = () => t.app.outbox.map((m) => [m.to, m.subject]).sort();
  const check = async (lines: Lines, extra?: object, now?: Date) => {
    await checkLines(ctx(), status(lines, extra), now);
    await drainJobs(t.app);
  };
  const incidents = () =>
    sql<{ key: string; state: string; recovered_at: string | null }>(
      'select key, state, recovered_at from notification_incidents order by started_at, key',
    );

  beforeAll(async () => {
    t = await createTestApp({
      modules: [...buffcoreModules(product), testing],
      product,
      env: { APE_ADMIN_URL: `${CONSOLE}/` },
    });
    const em = t.app.orm.em.fork();
    const now = new Date();
    for (const [who, name, locale] of [
      [ARI, 'Ari Made-up', 'en'],
      [BEA, 'Bea Made-up', 'es'],
      [DEE, 'Dee Made-up', 'en'],
    ] as const) {
      em.create(User, {
        id: who.id,
        name,
        email: who.email,
        emailVerified: true,
        locale,
        createdAt: now,
        updatedAt: now,
      });
    }
    em.create(Operator, { userId: ARI.id, roles: ['owner'] });
    em.create(Operator, { userId: BEA.id, roles: ['support', 'owner'] });
    em.create(Operator, { userId: DEE.id, roles: ['support'] });
    await em.flush();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(async () => {
    await drainJobs(t.app);
    await sql('delete from notifications');
    await sql('delete from notification_incidents');
    await sql('delete from notification_settings');
    await t.app.redis.del(heartbeatKey(t.app));
    t.app.outbox.length = 0;
    pushes.length = 0;
    services.mailFails = false;
  });
  afterEach(() => vi.useRealTimers());

  it('the switches: urgent on and the digest off until changed, each saved alone, for those who see Status', async () => {
    const read = (who: { id: string }, roles?: string[]) =>
      t.server.inject({ url: '/v1/admin/notifications/alerts', headers: as(who, roles) });
    expect((await read(ARI)).json()).toEqual({ urgent: true, digest: false });
    expect((await setAlerts(ARI, { digest: true })).json()).toEqual({ urgent: true, digest: true });
    expect((await setAlerts(ARI, { urgent: false })).json()).toEqual({
      urgent: false,
      digest: true,
    });
    expect((await read(ARI)).json()).toEqual({ urgent: false, digest: true });
    // The general settings, saved after, keep them.
    const put = await t.server.inject({
      method: 'PUT',
      url: '/v1/notifications/settings',
      headers: as(ARI),
      payload: { off: {}, quietHours: { from: '22:00', to: '07:00', timeZone: 'UTC' } },
    });
    expect(put.statusCode).toBe(200);
    expect((await read(ARI)).json()).toEqual({ urgent: false, digest: true });
    // Bea's are her own; support can't see Status, so has none.
    expect((await read(BEA)).json()).toEqual({ urgent: true, digest: false });
    expect((await read(DEE, ['support'])).statusCode).toBe(403);
  });

  it('a line going down sends one email and one push to each with urgent on; staying down nothing; healthy again one notice', async () => {
    await check({ worker: 'down' });
    expect(emails()).toEqual([
      [ARI.email, 'test: Worker is down'],
      [BEA.email, 'test: Proceso de tareas está caído'],
    ]);
    const toAri = t.app.outbox.find((m) => m.to === ARI.email);
    expect(toAri?.text).toContain('Worker went down at');
    expect(toAri?.text).toContain(`What happened, and what to check: ${CONSOLE}/operations/status`);
    expect(pushes.map((p) => [p.to.id, p.title, p.link]).sort()).toEqual(
      [
        [ARI.id, 'Worker is down', `${CONSOLE}/operations/status`],
        [BEA.id, 'Proceso de tareas está caído', `${CONSOLE}/operations/status`],
      ].sort(),
    );

    t.app.outbox.length = 0;
    pushes.length = 0;
    await check({ worker: 'down' });
    await check({ worker: 'degraded' });
    expect(t.app.outbox).toEqual([]);
    expect(pushes).toEqual([]);

    await check({});
    expect(emails()).toEqual([
      [ARI.email, 'test: Worker is healthy again'],
      [BEA.email, 'test: Proceso de tareas vuelve a estar bien'],
    ]);
    expect(pushes.map((p) => p.title).sort()).toEqual([
      'Proceso de tareas vuelve a estar bien',
      'Worker is healthy again',
    ]);
    expect(await incidents()).toEqual([
      { key: 'status.processes.worker', state: 'down', recovered_at: expect.any(String) },
    ]);
  });

  it('degraded and unknown page nobody, and a spell that changes state starts another', async () => {
    await check({ email: 'degraded', backup: 'unknown' });
    await check({ email: 'degraded', backup: 'degraded' });
    await check({});
    expect(t.app.outbox).toEqual([]);
    expect(pushes).toEqual([]);
    expect((await incidents()).map((i) => [i.key, i.state, i.recovered_at !== null])).toEqual([
      ['status.backups.backup', 'unknown', true],
      ['status.channels.email', 'degraded', true],
      ['status.backups.backup', 'degraded', true],
    ]);
  });

  it('a channel or an AI provider with no traffic records nothing, and leaves an open spell be', async () => {
    const quietAi = {
      ai: [{ provider: 'anthropic', state: 'unknown', calls: 0, failed: 0, lastCallAt: null }],
    };
    await check({ email: 'unknown' }, quietAi);
    expect(await incidents()).toEqual([]);
    await check({ email: 'degraded' });
    await check({ email: 'unknown' }, quietAi);
    expect((await incidents()).map((i) => [i.key, i.recovered_at])).toEqual([
      ['status.channels.email', null],
    ]);
  });

  it('an operator with urgent alerts off gets nothing', async () => {
    await setAlerts(BEA, { urgent: false });
    await check({ api: 'down' });
    await check({});
    expect(emails().map(([to]) => to)).toEqual([ARI.email, ARI.email]);
    expect(pushes.every((p) => p.to.id === ARI.id)).toBe(true);
  });

  it('takes a module’s lines alike, by their key, with the link to their screen', async () => {
    const modules = (state: string) => ({
      modules: [
        {
          key: 'payments',
          name: 'Payments',
          lines: [{ key: 'payments.webhooks', name: 'Webhooks', state, screen: '/ext/payments' }],
        },
      ],
    });
    expect(linesOf(status({}, modules('down'))).at(-1)).toEqual({
      key: 'payments.webhooks',
      name: 'Payments: Webhooks',
      state: 'down',
      link: '/ext/payments',
    });
    await check({}, modules('down'));
    expect(emails()).toEqual([
      [ARI.email, 'test: Payments: Webhooks is down'],
      [BEA.email, 'test: Payments: Webhooks está caído'],
    ]);
    expect(pushes[0]?.link).toBe(`${CONSOLE}/ext/payments`);
    // A run that doesn't return the line leaves it open.
    await check({});
    expect((await incidents())[0]?.recovered_at).toBeNull();
  });

  it('the job reads Status as its route does: a module’s line down, then back', async () => {
    const run = async () => {
      await alertsJob.run(undefined, ctx());
      await drainJobs(t.app);
    };
    const queueMail = () =>
      t.app.outbox.filter((m) => m.subject.includes('Queue')).map((m) => [m.to, m.subject]);
    queue.state = 'down';
    await run();
    await run();
    expect(queueMail().sort()).toEqual([
      [ARI.email, 'test: testing: Queue is down'],
      [BEA.email, 'test: testing: Queue está caído'],
    ]);
    expect(pushes.filter((p) => p.title.includes('Queue')).map((p) => p.link)).toEqual([
      `${CONSOLE}/ext/queue`,
      `${CONSOLE}/ext/queue`,
    ]);
    t.app.outbox.length = 0;
    queue.state = 'healthy';
    await run();
    await run();
    expect(queueMail().sort()).toEqual([
      [ARI.email, 'test: testing: Queue is healthy again'],
      [BEA.email, 'test: testing: Queue vuelve a estar bien'],
    ]);
    // BuffCore's own lines nobody hears from here (the API never beat) are unknown: no page.
    expect(t.app.outbox.every((m) => m.subject.includes('Queue'))).toBe(true);
  });

  it('a module raises and clears its own: once each, never closed by Status, nothing about a person', async () => {
    const alert = {
      key: 'imports.nightly',
      name: 'Nightly import for ari@example.test',
      link: '/ext/imports',
    };
    await raiseIncident(ctx(), alert);
    await raiseIncident(ctx(), alert);
    await drainJobs(t.app);
    expect(emails().map(([to]) => to)).toEqual([ARI.email, BEA.email]);
    const subject = t.app.outbox.find((m) => m.to === ARI.email)?.subject ?? '';
    expect(subject).toMatch(/^test: Nightly import for .* is down$/);
    expect(subject).not.toContain('ari@example.test');
    expect(pushes[0]?.link).toBe(`${CONSOLE}/ext/imports`);

    t.app.outbox.length = 0;
    await check({});
    expect(t.app.outbox).toEqual([]);
    await clearIncident(ctx(), 'imports.nightly');
    await clearIncident(ctx(), 'imports.nightly');
    await drainJobs(t.app);
    expect(emails().map(([, s]) => s)).toEqual([
      expect.stringMatching(/is healthy again$/),
      expect.stringMatching(/vuelve a estar bien$/),
    ]);
  });

  it('email failing never stops the push or the job, and the incident is kept', async () => {
    services.mailFails = true;
    await check({ api: 'down' });
    expect(t.app.outbox).toEqual([]);
    expect(pushes).toHaveLength(2);
    const rows = await sql<{ channel: string; status: string }>(
      "select channel, status from notifications where kind = 'notifications.incident' order by channel",
    );
    expect(rows.map((r) => [r.channel, r.status])).toEqual([
      ['email', 'failed'],
      ['email', 'failed'],
      ['push', 'sent'],
      ['push', 'sent'],
    ]);
    expect((await incidents()).map((i) => i.key)).toEqual(['status.processes.api']);
  });

  describe('the API’s watch of the processes that run jobs', () => {
    /** The worker's last beat, `ago` ms before now, saying it runs jobs. */
    const beat = (ago: number, extra: object = {}) =>
      t.app.redis.hset(
        heartbeatKey(t.app),
        'worker',
        JSON.stringify({
          at: new Date(Date.now() - ago).toISOString(),
          release: 'test',
          jobs: true,
          ...extra,
        }),
      );
    const stale = () => beat(HEARTBEAT_EXPIRES_MS + 1_000);
    const sendJobs = () => queuedJobs(t.app, 'notifications.send');
    const workerMail = () => emails().filter(([, subject]) => /Worker|Proceso/.test(subject ?? ''));

    it('a stopped worker: the incident opens and the email and push go at once, no job queued; staying down nothing; back, one recovery notice', async () => {
      await stale();
      await watchJobProcesses(t.app);
      expect(emails()).toEqual([
        [ARI.email, 'test: Worker is down'],
        [BEA.email, 'test: Proceso de tareas está caído'],
      ]);
      expect(pushes.map((p) => p.title).sort()).toEqual([
        'Proceso de tareas está caído',
        'Worker is down',
      ]);
      expect(await sendJobs()).toEqual([]);
      expect((await incidents()).map((i) => [i.key, i.state, i.recovered_at])).toEqual([
        ['status.processes.worker', 'down', null],
      ]);

      t.app.outbox.length = 0;
      pushes.length = 0;
      await watchJobProcesses(t.app);
      expect(t.app.outbox).toEqual([]);

      await beat(0);
      await watchJobProcesses(t.app);
      await watchJobProcesses(t.app);
      expect(emails()).toEqual([
        [ARI.email, 'test: Worker is healthy again'],
        [BEA.email, 'test: Proceso de tareas vuelve a estar bien'],
      ]);
      expect(pushes).toHaveLength(2);
      expect(await sendJobs()).toEqual([]);
    });

    it('the watch and the worker’s alerts job see the same change: one notice each way', async () => {
      const both = async () => {
        await Promise.all([watchJobProcesses(t.app), alertsJob.run(undefined, ctx())]);
        await drainJobs(t.app);
      };
      await stale();
      await both();
      expect(workerMail()).toEqual([
        [ARI.email, 'test: Worker is down'],
        [BEA.email, 'test: Proceso de tareas está caído'],
      ]);
      t.app.outbox.length = 0;
      await beat(0);
      await both();
      expect(workerMail()).toEqual([
        [ARI.email, 'test: Worker is healthy again'],
        [BEA.email, 'test: Proceso de tareas vuelve a estar bien'],
      ]);
      expect(pushes.filter((p) => /Worker|Proceso/.test(p.title))).toHaveLength(4);
    });

    it('an email failing still sends the push', async () => {
      services.mailFails = true;
      await stale();
      await watchJobProcesses(t.app);
      expect(t.app.outbox).toEqual([]);
      expect(pushes).toHaveLength(2);
      const rows = await sql<{ channel: string; status: string }>(
        "select channel, status from notifications where kind = 'notifications.incident' order by channel",
      );
      expect(rows.map((r) => [r.channel, r.status])).toEqual([
        ['email', 'failed'],
        ['email', 'failed'],
        ['push', 'sent'],
        ['push', 'sent'],
      ]);
    });

    it('a clean stop (a deploy restarting it) pages only once its beat expires', async () => {
      await beat(1_000, { stopped: true });
      await watchJobProcesses(t.app);
      expect(await incidents()).toEqual([]);
      await beat(HEARTBEAT_EXPIRES_MS + 1_000, { stopped: true });
      await watchJobProcesses(t.app);
      expect((await incidents()).map((i) => i.key)).toEqual(['status.processes.worker']);
    });

    it('a product with no worker process declared: the watch does nothing', async () => {
      await stale();
      await watchJobProcesses({ ...t.app, product: { ...t.app.product, processes: [] } });
      expect(await incidents()).toEqual([]);
      expect(t.app.outbox).toEqual([]);
      expect(pushes).toEqual([]);
    });
  });

  describe('the daily digest', () => {
    /** Ari reads New York's time; 12:00 UTC on the 13th is 8:00 there. */
    const at = (iso: string) => new Date(iso);
    const digestAt = async (iso: string) => {
      vi.useFakeTimers({ toFake: ['Date'], now: at(iso) });
      await sendDigests(ctx(), at(iso));
      vi.useRealTimers();
      await drainJobs(t.app);
    };
    beforeEach(async () => {
      await setAlerts(ARI, { digest: true });
      await t.server.inject({
        method: 'PUT',
        url: '/v1/notifications/settings',
        headers: as(ARI),
        payload: {
          off: {},
          quietHours: { from: '22:00', to: '07:00', timeZone: 'America/New_York' },
        },
      });
      await setAlerts(BEA, { urgent: false });
    });

    it('comes at 8:00 in the operator’s time zone, once, with the day before’s incidents', async () => {
      // On the 11th, gone the same day; on the 12th, degraded three times, then down and still
      // open; on the 13th before 8:00, not yet the day being told.
      await checkLines(ctx(), status({ email: 'degraded' }), at('2026-10-11T15:00:00Z'));
      await checkLines(ctx(), status({}), at('2026-10-11T16:00:00Z'));
      await checkLines(ctx(), status({ email: 'degraded' }), at('2026-10-12T15:00:00Z'));
      await checkLines(ctx(), status({}), at('2026-10-12T15:10:00Z'));
      await checkLines(ctx(), status({ email: 'degraded' }), at('2026-10-12T16:00:00Z'));
      await checkLines(ctx(), status({}), at('2026-10-12T16:05:00Z'));
      await checkLines(ctx(), status({ email: 'degraded' }), at('2026-10-12T17:05:00Z'));
      await checkLines(ctx(), status({}), at('2026-10-12T17:40:00Z'));
      await checkLines(ctx(), status({ backup: 'down' }), at('2026-10-13T02:00:00Z'));
      await checkLines(
        ctx(),
        status({ backup: 'down', api: 'unknown' }),
        at('2026-10-13T11:00:00Z'),
      );
      await drainJobs(t.app);
      t.app.outbox.length = 0;
      pushes.length = 0;

      await digestAt('2026-10-13T11:45:00Z');
      expect(t.app.outbox).toEqual([]);
      await digestAt('2026-10-13T12:00:00Z');
      expect(emails()).toEqual([[ARI.email, 'test: 2 incidents on Monday, October 12, 2026']]);
      const text = t.app.outbox[0]?.text ?? '';
      expect(text).toContain('What went wrong on Monday, October 12, 2026:');
      // The line that flapped three times is one item: its first start, its last end.
      expect(text).toMatch(
        /Email: degraded from Oct 12, 2026, 11:00.AM to Oct 12, 2026, 1:40.PM\./,
      );
      expect(text.match(/Email:/g)).toHaveLength(1);
      expect(text).toMatch(/Backups: down since Oct 12, 2026, 10:00.PM, not recovered yet\./);
      expect(text).toContain(`Everything as it is now: ${CONSOLE}/operations/status`);
      expect(text).not.toContain('API');
      // Bea has the digest off; nobody gets a push.
      expect(pushes).toEqual([]);

      t.app.outbox.length = 0;
      await digestAt('2026-10-13T12:15:00Z');
      expect(t.app.outbox).toEqual([]);
    });

    it('sends nothing on a quiet day', async () => {
      await digestAt('2026-10-13T12:00:00Z');
      expect(t.app.outbox).toEqual([]);
      expect(await sql("select id from notifications where kind = 'notifications.digest'")).toEqual(
        [],
      );
    });
  });
});
