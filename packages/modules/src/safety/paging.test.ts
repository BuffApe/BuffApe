// Paging: a flag at or above the product's pageAt (by default high) pages every active Owner once
// it commits, by email and push in each Owner's language, and once more after 15 minutes if
// nobody opened, assigned or decided it. A page holds nothing of the flag but its severity and
// display ID. Made-up people, IDs and words only.
import { defineProduct } from '@buffcore/config';
import type { FlagSeverity } from '@buffcore/contracts/inbox';
import { uuidv7 } from '@buffcore/db';
import {
  type Actor,
  type App,
  defineModule,
  type OutgoingPush,
  type PushOutcome,
} from '@buffcore/server';
import {
  actAs,
  createTestApp,
  drainJobs,
  queuedJobs,
  type TestApp,
  testRedisKeys,
} from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { Operator, User } from '../identity/entities.ts';
import { buffcoreModules } from '../index.ts';
import { sendPush } from '../notifications/index.ts';
import { raiseFlag } from './flags.ts';
import { AGAIN_MINUTES, PAGE_JOB, pageJob, pages } from './paging.ts';

const product = defineProduct({
  name: 'test',
  buffcore: '0.6.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['safety'],
});

/** Made-up operators: two active Owners (Bea reads Spanish), a disabled Owner, a support operator. */
const ARI = { id: uuidv7(), email: 'ari@example.test' };
const BEA = { id: uuidv7(), email: 'bea@example.test' };
const CY = uuidv7();
const DEE = uuidv7();

/** What a flag holds that a page must never carry. */
const SECRET = {
  subject: 'Plum-kettle worry in a session',
  type: 'plum_worry',
  ref: `session:${uuidv7()}`,
  accountId: uuidv7(),
  profileId: uuidv7(),
  rule: 'made-up-rule-77',
};

const pushes: OutgoingPush[] = [];
const services = { mailFails: false, push: 'sent' as 'sent' | 'failed' };

/** Test-only: email and push that remember or fail. */
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers: email and push that remember or fail.',
  hooks: {
    'server.sendMail': async () => {
      if (services.mailFails) throw new Error('Refused by the made-up mail service');
      return null;
    },
  },
  contributes: [
    sendPush.add(async (_ctx, message): Promise<PushOutcome> => {
      pushes.push(message);
      return services.push === 'sent'
        ? { status: 'sent' }
        : { status: 'failed', reason: 'made_up_refusal' };
    }),
  ],
});

const owner = actAs({ kind: 'operator', id: ARI.id, roles: ['owner'] });
const support = actAs({ kind: 'operator', id: DEE, roles: ['support'] });

/** Every log line the app writes, at every level, until `stop()`. */
function captureLogs(app: App) {
  const lines: string[] = [];
  const log = app.log as unknown as Record<symbol, unknown> & { level: string };
  let holder: object | null = log;
  let sym: symbol | undefined;
  while (holder && !sym) {
    sym = Object.getOwnPropertySymbols(holder).find((s) => s.description === 'pino.stream');
    if (!sym) holder = Object.getPrototypeOf(holder);
  }
  if (!sym || !holder) throw new Error('no pino stream to capture');
  const target = holder as Record<symbol, unknown>;
  const stream = target[sym];
  const level = log.level;
  target[sym] = { write: (line: string) => void lines.push(line) };
  log.level = 'trace';
  return {
    lines,
    stop() {
      target[sym as symbol] = stream;
      log.level = level;
    },
  };
}

describe('paging', () => {
  let t: TestApp;
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const input = (severity: FlagSeverity) => ({
    type: SECRET.type,
    severity,
    subject: SECRET.subject,
    ref: SECRET.ref,
    accountId: SECRET.accountId,
    profileId: SECRET.profileId,
    detail: { rule: SECRET.rule, score: 0.97 },
  });
  const raise = (severity: FlagSeverity) => raiseFlag(t.app.ctx(), input(severity));
  const link = (itemId: string) => `https://console.example.test/inbox/safety?item=${itemId}`;
  /** Who got an email, and its subject, by address. */
  const emails = () =>
    t.app.outbox
      .map((m) => [m.to, m.subject])
      .sort(([a], [b]) => String(a).localeCompare(String(b)));
  const pageRows = () =>
    sql<{ recipient_id: string; channel: string; status: string; reason: string | null }>(
      `select recipient_id, channel, status, reason from notifications
        where kind = 'inbox.page' order by recipient_id, channel`,
    );
  /** The second page, waiting in the queue under its key. */
  const againJob = async (displayId: string) =>
    (await queuedJobs(t.app, PAGE_JOB)).find((j) => j.key === `${displayId}:again`);
  /** Every job the queue holds, as text. */
  const queueText = async () => JSON.stringify(await sql('select * from buffcore_jobs'));
  /** Every string and hash value in this app's Redis keys. */
  async function redisText(): Promise<string> {
    const values: string[] = [];
    for (const key of await testRedisKeys(t.app.redis, `${t.app.keyPrefix}*`)) {
      const type = await t.app.redis.type(key);
      if (type === 'string') values.push((await t.app.redis.get(key)) ?? '');
      if (type === 'hash') values.push(JSON.stringify(await t.app.redis.hgetall(key)));
    }
    return values.join('\n');
  }

  beforeAll(async () => {
    t = await createTestApp({
      modules: [...buffcoreModules(product), testing],
      product,
      env: { APE_ADMIN_URL: 'https://console.example.test/' },
    });
    const em = t.app.orm.em.fork();
    const now = new Date();
    const person = (id: string, name: string, email: string, locale: string) =>
      em.create(User, {
        id,
        name,
        email,
        emailVerified: true,
        locale,
        createdAt: now,
        updatedAt: now,
      });
    person(ARI.id, 'Ari Made-up', ARI.email, 'en');
    person(BEA.id, 'Bea Made-up', BEA.email, 'es');
    person(CY, 'Cy Made-up', 'cy@example.test', 'en');
    person(DEE, 'Dee Made-up', 'dee@example.test', 'en');
    em.create(Operator, { userId: ARI.id, roles: ['owner'] });
    em.create(Operator, { userId: BEA.id, roles: ['support', 'owner'] });
    em.create(Operator, { userId: CY, roles: ['owner'], status: 'disabled' });
    em.create(Operator, { userId: DEE, roles: ['support'] });
    await em.flush();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(async () => {
    await drainJobs(t.app);
    await sql('delete from notifications');
    t.app.outbox.length = 0;
    pushes.length = 0;
    services.mailFails = false;
    services.push = 'sent';
  });

  it('pages at the product’s pageAt or above', () => {
    expect(pages('high', 'high')).toBe(true);
    expect(pages('medium', 'high')).toBe(false);
    expect(pages('low', 'high')).toBe(false);
    expect(pages('medium', 'medium')).toBe(true);
    expect(pages('high', 'medium')).toBe(true);
    expect(pages('low', 'medium')).toBe(false);
  });

  it('pages every active Owner once, by email and push in their language; medium and low page nobody', async () => {
    const medium = await raise('medium');
    const low = await raise('low');
    await drainJobs(t.app);
    expect(t.app.outbox).toEqual([]);
    expect(pushes).toEqual([]);
    expect(await pageRows()).toEqual([]);
    expect(await againJob(medium.displayId)).toBeUndefined();
    expect(await againJob(low.displayId)).toBeUndefined();

    const high = await raise('high');
    await drainJobs(t.app);
    const id = high.displayId;
    expect(emails()).toEqual([
      [ARI.email, `Safety flag ${id}: high severity`],
      [BEA.email, `Aviso de seguridad ${id}: gravedad alta`],
    ]);
    const toAri = t.app.outbox.find((m) => m.to === ARI.email);
    expect(toAri?.text).toContain(`Safety flag ${id} was raised in test, with high severity.`);
    expect(toAri?.text).toContain(`Open it in the admin console: ${link(high.id)}`);
    expect(t.app.outbox.find((m) => m.to === BEA.email)?.text).toContain(
      'Este correo no incluye detalles a propósito.',
    );
    expect(pushes.map((p) => [p.to, p.title, p.body, p.link])).toEqual(
      expect.arrayContaining([
        [
          { kind: 'operator', id: ARI.id },
          `Safety flag ${id}`,
          'High severity. Open it in the console.',
          link(high.id),
        ],
        [
          { kind: 'operator', id: BEA.id },
          `Aviso de seguridad ${id}`,
          'Gravedad alta. Ábrelo en la consola.',
          link(high.id),
        ],
      ]),
    );
    expect(pushes).toHaveLength(2);
    expect((await pageRows()).map((r) => [r.recipient_id, r.channel, r.status]).sort()).toEqual(
      [
        [ARI.id, 'email', 'sent'],
        [ARI.id, 'push', 'sent'],
        [BEA.id, 'email', 'sent'],
        [BEA.id, 'push', 'sent'],
      ].sort(),
    );

    // The flag's page in the console says who was paged and when.
    const opened = await t.server.inject({ url: `/v1/admin/inbox/${high.id}`, headers: owner });
    const paged = opened.json().detail.paged as { at: string; to: string[] };
    expect([...paged.to].sort()).toEqual([ARI.id, BEA.id].sort());
    expect(Date.now() - Date.parse(paged.at)).toBeLessThan(60_000);
  });

  it('holds nothing of the flag but its severity, display ID and link: not the email, push, delivery log, job or a log', async () => {
    const logs = captureLogs(t.app);
    try {
      // Raised by a member of the flag's account (a report, say): the page runs as the system.
      const member: Actor = { kind: 'member', id: uuidv7(), accountIds: [SECRET.accountId] };
      const flag = await raiseFlag(t.app.ctx({ actor: member }), input('high'));
      const id = flag.displayId;
      // Before it runs, the page's job holds the display ID alone.
      const [queued] = await sql<{ payload: unknown; actor: unknown }>(
        'select payload, actor from buffcore_jobs where name = ? and key = ?',
        [PAGE_JOB, id],
      );
      expect(queued?.payload).toEqual({ displayId: id });
      expect(queued?.actor).toEqual({ kind: 'system', id: 'system' });
      // Run as the worker would, so the messages wait to be sent: their data is the page's words.
      await pageJob.run({ displayId: id }, t.app.ctx());
      const waiting = await sql<{ data: unknown }>(
        `select data from notifications where kind = 'inbox.page'`,
      );
      expect(waiting.map((r) => r.data)).toEqual(
        Array(4).fill({ severity: 'high', displayId: id, link: link(flag.id), minutes: null }),
      );
      const queuedText = await queueText();
      await drainJobs(t.app);

      const seen = [
        queuedText,
        await queueText(),
        await redisText(),
        JSON.stringify(t.app.outbox),
        JSON.stringify(pushes),
        JSON.stringify(await sql('select * from notifications')),
        logs.lines.join('\n'),
      ].join('\n');
      expect(seen).toContain(id);
      // The link names the flag by its record ID; the queued job holds its display ID alone.
      expect(queuedText).not.toContain(flag.id);
      for (const value of [...Object.values(SECRET), 'Plum-kettle', member.id]) {
        expect(seen).not.toContain(value);
      }
    } finally {
      logs.stop();
    }
  });

  it('pages once more after 15 minutes, only when nobody opened, assigned or decided the flag', async () => {
    const [opened, assigned, undone, decided, untouched] = [
      await raise('high'),
      await raise('high'),
      await raise('high'),
      await raise('high'),
      await raise('high'),
    ];
    const flags = [opened, assigned, undone, decided, untouched];
    await drainJobs(t.app);
    expect(t.app.outbox).toHaveLength(10);

    // The second page waits in the queue as a delayed job (a restart keeps it), one per flag by
    // its key, for 15 minutes (give or take the database's clock against this one's).
    const waiting = await Promise.all(flags.map((f) => againJob(f.displayId)));
    for (const [i, job] of waiting.entries()) {
      const wait = (job?.runAt.getTime() ?? 0) - Date.now();
      expect(Math.abs(wait - AGAIN_MINUTES * 60_000)).toBeLessThan(15_000);
      expect(job?.payload).toEqual({ displayId: flags[i]?.displayId, again: true });
    }

    const post = (path: string, payload: object) =>
      t.server.inject({ method: 'POST', url: `/v1/admin/inbox/${path}`, payload, headers: owner });
    expect(
      (await t.server.inject({ url: `/v1/admin/inbox/${opened.id}`, headers: owner })).statusCode,
    ).toBe(200);
    expect((await post(`${assigned.id}/assign`, { assigneeId: BEA.id })).statusCode).toBe(200);
    expect((await post(`${undone.id}/assign`, { assigneeId: BEA.id })).statusCode).toBe(200);
    expect((await post(`${undone.id}/assign`, { assigneeId: null })).statusCode).toBe(200);
    const note = { decision: 'not_a_concern', note: 'A made-up false alarm.' };
    expect((await post(`${decided.id}/decide`, note)).statusCode).toBe(200);
    // A refused look is not a look.
    expect(
      (await t.server.inject({ url: `/v1/admin/inbox/${untouched.id}`, headers: support }))
        .statusCode,
    ).toBe(403);
    t.app.outbox.length = 0;
    pushes.length = 0;

    // Fifteen minutes on, the worker runs each second page as queued.
    for (const job of waiting) await pageJob.run(job?.payload, t.app.ctx());
    await drainJobs(t.app);
    const id = untouched.displayId;
    expect(emails()).toEqual([
      [ARI.email, `Still open: safety flag ${id}`],
      [BEA.email, `Sigue abierto: aviso de seguridad ${id}`],
    ]);
    expect(t.app.outbox.find((m) => m.to === ARI.email)?.text).toContain(
      `Safety flag ${id} is still open. Nobody has opened, assigned or decided it in 15 minutes.`,
    );
    expect(pushes.map((p) => [p.title, p.body, p.link])).toEqual(
      expect.arrayContaining([
        [`Still open: ${id}`, 'Nobody has opened it in 15 minutes.', link(untouched.id)],
        [`Sigue abierto: ${id}`, 'Nadie lo ha abierto en 15 minutos.', link(untouched.id)],
      ]),
    );
    expect(pushes).toHaveLength(2);
    // Twice at most: the second page queues nothing after it.
    const left = (await queuedJobs(t.app, PAGE_JOB)).filter((j) => j.key?.startsWith(id));
    expect(left.map((j) => j.key)).toEqual([`${id}:again`]);
  });

  it('waits for the raiser’s transaction: pages once the flag commits, nobody for one rolled back', async () => {
    const ctx = t.app.ctx();
    let draining: Promise<void> | undefined;
    const flag = await ctx.em.transactional(async (em) => {
      const raised = await raiseFlag({ ...ctx, em }, input('high'));
      draining = drainJobs(t.app);
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(t.app.outbox).toEqual([]);
      return raised;
    });
    // The page was queued in the raiser's transaction: the worker sees it once that commits.
    await draining;
    await drainJobs(t.app);
    expect(emails().map(([to, subject]) => [to, subject?.includes(flag.displayId)])).toEqual([
      [ARI.email, true],
      [BEA.email, true],
    ]);

    t.app.outbox.length = 0;
    let lost = '';
    const failing = ctx.em.transactional(async (em) => {
      lost = (await raiseFlag({ ...ctx, em }, input('high'))).displayId;
      throw new Error('The made-up work that found it failed');
    });
    await expect(failing).rejects.toThrow('The made-up work that found it failed');
    await drainJobs(t.app);
    expect(t.app.outbox).toEqual([]);
    expect(await againJob(lost)).toBeUndefined();
  });

  it('keeps a page that fails to send in the delivery log, failed with its reason', async () => {
    services.mailFails = true;
    services.push = 'failed';
    await raise('high');
    await drainJobs(t.app);
    const rows = await pageRows();
    expect(rows).toHaveLength(4);
    for (const r of rows) {
      expect(r.status).toBe('failed');
      expect(r.reason).toBe(
        r.channel === 'email' ? 'Refused by the made-up mail service' : 'made_up_refusal',
      );
    }
  });

  it('fails loudly with no active Owner to page, and pages again later', async () => {
    const em = t.app.orm.em.fork();
    await em.nativeUpdate(Operator, { userId: { $in: [ARI.id, BEA.id] } }, { status: 'disabled' });
    try {
      const flag = await raise('high');
      await expect(drainJobs(t.app)).rejects.toThrow(
        `No active Owner to page about ${flag.displayId}`,
      );
      // The job's writes rolled back with it, the second page too; the first tries again.
      expect(await againJob(flag.displayId)).toBeUndefined();
      const [first] = (await queuedJobs(t.app, PAGE_JOB)).filter((j) => j.key === flag.displayId);
      expect(first).toMatchObject({ state: 'waiting', attempts: 1 });
      await sql('delete from buffcore_jobs');
    } finally {
      await em.nativeUpdate(Operator, { userId: { $in: [ARI.id, BEA.id] } }, { status: 'active' });
    }
  });
});
