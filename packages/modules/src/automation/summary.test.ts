// The weekly summary: last week's numbers gathered in code, a page written from them in each
// Owner's language by one call each, kept for the Overview and emailed to every active Owner in
// their language, once a week. With the purpose off no model is called and the numbers go alone.
// Counts and the business's own words only: no name, address or person's words. Made-up data only.
import { uuidv7 } from '@buffcore/db';
import { drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InboxItem, ProblemReport } from '../inbox/entities.ts';
import { setSwitch } from '../ops/switches.ts';
import { automationModule } from './manifest.ts';
import { overviewLink, SUMMARY, SUMMARY_EVERY, SUMMARY_JOB, writeSummary } from './summary.ts';
import { ARI, ari, ariActor, BEA, BO, bea, office, PAGE } from './test/office.ts';
import { lastWeek, weekNumbers } from './week.ts';

/** Monday 8 June 2026, noon UTC: the week is 1 to 7 June. */
const NOW = new Date('2026-06-08T12:00:00Z');
const IN_WEEK = new Date('2026-06-03T09:00:00Z');
const BEFORE = new Date('2026-05-28T09:00:00Z');
/** What a report says: no summary keeps it. */
const WORDS = 'The plum-kettle note vanished.';

describe('the weekly summary', () => {
  let t: TestApp;
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const summaryCalls = () =>
    sql<{ status: string; locale: string; input: unknown }>(
      'select status, locale, input from ai_calls where purpose = ? order by at',
      [SUMMARY],
    );
  const read = (headers: Record<string, string>) =>
    t.server.inject({ url: '/v1/admin/automation/summary', headers });

  async function seedWeek() {
    const em = t.app.orm.em.fork();
    // Three people active in the week (one twice), one only before it.
    for (const [who, at] of [
      ['a', IN_WEEK],
      ['a', IN_WEEK],
      ['b', IN_WEEK],
      ['c', new Date('2026-06-07T23:00:00Z')],
      ['d', BEFORE],
    ] as const) {
      await em.execute(
        `insert into events (id, name, at, received_at, actor_kind, actor_id, surface, app_version,
           platform, locale, props) values (?, 'app_opened', ?, ?, 'member', ?, 'app', '1.0.0', 'web', 'en', '{}')`,
        [uuidv7(), at, at, who],
      );
    }
    // Two reports in the week, one before; two flags (one high) in the week, one before.
    const item = (kind: string, createdAt: Date, severity?: 'high' | 'medium') =>
      em.create(InboxItem, {
        displayId: `IN-${uuidv7().slice(-6).toUpperCase()}`,
        kind,
        subject: kind,
        ref: `${kind}:${uuidv7()}`,
        detail: {},
        createdAt,
        ...(severity ? { severity } : {}),
      });
    for (const at of [IN_WEEK, IN_WEEK, BEFORE]) {
      const it = item('report', at);
      em.create(ProblemReport, {
        itemId: it.id,
        category: 'problem',
        reportText: WORDS,
        locale: 'es',
        userId: BO.id,
        accountId: BO.account,
        createdAt: at,
      });
    }
    item('flag', IN_WEEK, 'high');
    item('flag', IN_WEEK, 'medium');
    item('flag', BEFORE, 'high');
    // Three AI drafts people finished in the week, one after it, one still waiting.
    const draft = (resolution: string | null, resolvedAt: Date | null) =>
      em.create(InboxItem, {
        displayId: `IN-${uuidv7().slice(-6).toUpperCase()}`,
        kind: 'ai_draft',
        subject: 'Reply to a report',
        ref: `item:${uuidv7()}`,
        detail: { action: 'inbox.reply_to_report' },
        ...(resolution ? { status: 'resolved' as const, resolution, resolvedAt } : {}),
      });
    draft('approved', IN_WEEK);
    draft('edited', IN_WEEK);
    draft('rejected', IN_WEEK);
    draft('approved', new Date('2026-06-08T09:00:00Z'));
    draft(null, null);
    await em.flush();
    // AI cost $1.50 in the week; a new kind of error in it and one before; backups.
    for (const [at, cost] of [
      [IN_WEEK, 1_250_000],
      [IN_WEEK, 250_000],
      [BEFORE, 9_000_000],
    ] as const) {
      await em.execute(
        `insert into ai_calls (id, at, purpose, profile_version, runtime, provider, model, status,
           fallback_used, locale, tokens_in, tokens_out, cost_micro_usd, latency_ms)
         values (?, ?, 'notes.title', 1, 'direct', 'anthropic', 'claude-haiku-5-5', 'ok', false, 'en', 10, 2, ?, 100)`,
        [uuidv7(), at, cost],
      );
    }
    for (const [at, n] of [
      [IN_WEEK, 1],
      [BEFORE, 2],
    ] as const) {
      await em.execute(
        `insert into error_groups (id, fingerprint, title, source, status, count, first_seen_at, last_seen_at)
         values (?, ?, 'TypeError: made-up', 'api', 'open', 1, ?, ?)`,
        [uuidv7(), `made-up-${n}`, at, at],
      );
    }
    for (const [kind, ok, at] of [
      ['backup', true, IN_WEEK],
      ['backup', true, IN_WEEK],
      ['restore_test', false, IN_WEEK],
      ['backup', false, BEFORE],
    ] as const) {
      await em.execute('insert into ops_backups (id, kind, at, ok) values (?, ?, ?, ?)', [
        uuidv7(),
        kind,
        at,
        ok,
      ]);
    }
  }

  beforeAll(async () => {
    t = await office({ features: ['analytics'] });
    await seedWeek();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('runs on Monday at noon UTC unless the product says when', () => {
    const classes = { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'internal' };
    const every = (summaryEvery?: string) =>
      automationModule({ classes, ...(summaryEvery ? { summaryEvery } : {}) }).jobs?.find(
        (j) => j.name === SUMMARY_JOB,
      )?.every;
    expect(SUMMARY_EVERY).toBe('0 12 * * 1');
    expect(every()).toBe(SUMMARY_EVERY);
    expect(every('0 18 * * 0')).toBe('0 18 * * 0');
  });

  it('writes a page per Owner language from the week’s numbers and emails each Owner theirs', async () => {
    await writeSummary(t.app.ctx(), NOW);
    const [row] = await sql<{
      week_from: string;
      week_to: string;
      numbers: unknown;
      pages: unknown;
    }>('select week_from, week_to, numbers, pages from automation_summaries');
    const numbers = {
      activeUsers: 3,
      sessions: null,
      reports: 2,
      flags: 2,
      highFlags: 1,
      waiting: expect.any(Number),
      aiCostMicro: 1_500_000,
      newErrors: 1,
      backups: { ok: 2, failed: 1 },
      drafts: { approved: 1, edited: 1, rejected: 1 },
    };
    expect(row).toEqual({ week_from: '2026-06-01', week_to: '2026-06-07', numbers, pages: PAGE });
    // Everything waiting in the inbox when it was written.
    const [open] = await sql<{ n: string }>(
      "select count(*) as n from inbox_items where status = 'open'",
    );
    expect((row?.numbers as { waiting: number } | undefined)?.waiting).toBe(Number(open?.n));

    // One call per language, given counts and the business's words only.
    const calls = await summaryCalls();
    expect(calls.map((c) => [c.status, c.locale]).sort()).toEqual([
      ['ok', 'en'],
      ['ok', 'es'],
    ]);
    const given = JSON.stringify(calls.map((c) => c.input));
    expect(given).toContain('Reply to a report');
    expect(given).toContain('Responder a un informe');
    for (const secret of [ARI.name, BEA.name, BO.name, BO.email, 'plum-kettle', BO.id]) {
      expect(given).not.toContain(secret);
      expect(JSON.stringify(row)).not.toContain(secret);
    }

    await drainJobs(t.app);
    const sent = Object.fromEntries(t.app.outbox.map((m) => [m.to, m]));
    expect(sent[ARI.email]?.subject).toBe('Your week in office: Jun 1, 2026 to Jun 7, 2026');
    expect(sent[ARI.email]?.text).toContain(PAGE.en[0]);
    for (const line of [
      'Active people: 3',
      'Reports: 2',
      'Flags raised: 2 (1 high)',
      'AI cost: $1.50',
      'New kinds of error: 1',
      'Backups and restore tests: 2 worked, 1 failed',
      'AI drafts: 1 approved, 1 edited, 1 rejected',
      'Open the Overview: https://console.example.test/',
    ])
      expect(sent[ARI.email]?.text).toContain(line);
    expect(sent[ARI.email]?.text).not.toContain('Live sessions');
    expect(sent[BEA.email]?.subject).toBe('Tu semana en office: del 1 jun 2026 al 7 jun 2026');
    expect(sent[BEA.email]?.text).toContain(PAGE.es[0]);
    expect(sent[BEA.email]?.text).toMatch(/Costo de IA: 1,50\sUS\$/);
    expect(Object.keys(sent).sort()).toEqual([ARI.email, BEA.email].sort());

    // Kept for the Overview, in the reader's language.
    expect((await read(ari)).json()).toEqual({
      week: {
        from: '2026-06-01',
        to: '2026-06-07',
        numbers,
        writtenAt: expect.any(String),
        paragraphs: PAGE.en,
      },
    });
    expect((await read(bea)).json().week.paragraphs).toEqual(PAGE.es);

    // Once a week: the same week again writes and sends nothing.
    t.app.outbox.length = 0;
    await writeSummary(t.app.ctx(), new Date('2026-06-08T18:00:00Z'));
    await drainJobs(t.app);
    expect(t.app.outbox).toEqual([]);
    expect(await summaryCalls()).toHaveLength(2);
  });

  it('with the purpose off, calls no model and sends the numbers alone', async () => {
    const ctx = t.app.ctx({ actor: ariActor });
    t.app.outbox.length = 0;
    await setSwitch(ctx, SUMMARY, true);
    try {
      await writeSummary(t.app.ctx(), new Date('2026-06-15T12:00:00Z'));
    } finally {
      await setSwitch(ctx, SUMMARY, false);
    }
    const statuses = (await summaryCalls()).map((c) => c.status);
    expect(statuses.filter((s) => s === 'ok')).toHaveLength(2);
    expect(statuses.filter((s) => s !== 'ok')).toEqual(['killed', 'killed']);
    await drainJobs(t.app);
    const toAri = t.app.outbox.find((m) => m.to === ARI.email);
    expect(toAri?.text).toContain('This week, the numbers alone: no summary was written.');
    expect(toAri?.text).toContain('Reports: 0');
    expect(toAri?.text).not.toContain(PAGE.en[0]);
    expect(t.app.outbox.find((m) => m.to === BEA.email)?.text).toContain(
      'Esta semana, solo los números: no se escribió ningún resumen.',
    );
    const latest = (await read(ari)).json().week;
    expect(latest).toMatchObject({ from: '2026-06-08', to: '2026-06-14', paragraphs: null });
  });
});

describe('a week without analytics', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await office();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('leaves active people and sessions out, as unknown', async () => {
    const numbers = await weekNumbers(t.app.ctx(), lastWeek(NOW), new Map());
    expect(numbers).toMatchObject({ activeUsers: null, sessions: null, reports: 0 });
    expect(
      await (await t.server.inject({ url: '/v1/admin/automation/summary', headers: ari })).json(),
    ).toEqual({
      week: null,
    });
  });
});

describe("the summary's link", () => {
  it("opens the console's Overview: at /app when a package answers the product's root", () => {
    const env = { APE_ADMIN_URL: 'https://console.example.test/' };
    expect(overviewLink({ env, product: {} } as never)).toBe('https://console.example.test/');
    expect(overviewLink({ env, product: { root: 'site' } } as never)).toBe(
      'https://console.example.test/app',
    );
  });
});
