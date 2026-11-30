// AI › Usage and costs on the server: sums over seeded `ai_calls` rows, the period, zeros for an
// empty one, the daily caps beside today's spend, and Owner only.
import type { AiUsage } from '@buffcore/contracts/ai';
import type { InferEntity } from '@buffcore/db';
import { defineModule } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AiCall, AiProfile } from './entities.ts';
import { aiModule } from './manifest.ts';

const OWNER_ID = '01928c6e-0000-7000-8000-00000000000a';
const id = (n: number) => `01928c6e-7000-7000-8000-${String(n).padStart(12, '0')}`;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const demo = defineModule({
  key: 'demo',
  description: 'A product module with a personal purpose and an authoring one.',
  purposes: [
    { key: 'demo.coach', class: 'learner', kind: 'call', instructions: { v1: 'Coach.' } },
    { key: 'demo.title', class: 'authoring', kind: 'call', instructions: { v1: 'Title.' } },
    { key: 'demo.free', class: 'authoring', kind: 'call', instructions: { v1: 'Free.' } },
  ],
});

const limits = (dailyCapMicroUsd?: number) => ({
  maxOutputTokens: 100,
  timeoutMs: 4000,
  ...(dailyCapMicroUsd === undefined ? {} : { dailyCapMicroUsd }),
});

const ai = aiModule({
  classes: {
    learner: { providers: ['anthropic'], personal: true },
    authoring: { providers: ['anthropic', 'google-vertex'] },
  },
  // demo.coach is capped by its starting profile (it never ran); demo.title is capped by a
  // published profile, which wins over its uncapped starting one; demo.free has no cap.
  profiles: {
    'demo.coach': {
      runtime: 'direct',
      candidates: [{ provider: 'anthropic', model: 'claude-haiku-5-5' }],
      instructions: 'v1',
      limits: limits(500),
    },
    'demo.title': {
      runtime: 'direct',
      candidates: [{ provider: 'anthropic', model: 'claude-haiku-5-5' }],
      instructions: 'v1',
      limits: limits(),
    },
  },
});

const as = (roles: string[]) => actAs({ kind: 'operator', id: OWNER_ID, roles });
const owner = as(['owner']);

const ZERO = { calls: 0, costMicroUsd: 0, tokensIn: 0, tokensOut: 0 };

describe('AI › Usage and costs route', () => {
  let t: TestApp;
  let day: (daysAgo: number) => string;
  let todayStart: Date;
  let monthStart: Date;
  const get = (url = '/v1/admin/ai/usage', headers = owner) => t.server.inject({ url, headers });
  const usage = async (query = '') => (await get(`/v1/admin/ai/usage${query}`)).json() as AiUsage;

  /** A logged call, `hours` after the start of the day `daysAgo` days back. */
  const call = (
    n: number,
    daysAgo: number,
    fields: Partial<InferEntity<typeof AiCall>>,
    hours = 1,
  ) => ({
    id: id(n),
    at: new Date(todayStart.getTime() - daysAgo * DAY + hours * HOUR),
    purpose: 'demo.title',
    profileVersion: 1,
    runtime: 'direct',
    provider: 'anthropic',
    model: 'claude-haiku-5-5',
    status: 'ok' as const,
    fallbackUsed: false,
    locale: 'en',
    input: null,
    output: null,
    steps: null,
    tokensIn: 0,
    tokensOut: 0,
    costMicroUsd: 0,
    latencyMs: 100,
    requestId: null,
    personRef: null,
    refs: null,
    error: null,
    checks: null,
    ...fields,
  });
  /** The seeded calls, by when and what they were. */
  const rows = () => [
    // today
    call(1, 0, { purpose: 'demo.coach', costMicroUsd: 300, tokensIn: 100, tokensOut: 20 }),
    call(2, 0, { purpose: 'demo.coach', costMicroUsd: 200, tokensIn: 50, tokensOut: 10 }, 2),
    call(3, 0, {
      provider: 'google-vertex',
      model: 'gemini-3-flash',
      costMicroUsd: 100,
      tokensIn: 40,
      tokensOut: 5,
    }),
    call(4, 0, { purpose: 'demo.coach', status: 'capped' }, 3),
    call(5, 0, { purpose: 'gone.away', costMicroUsd: 11, tokensIn: 3, tokensOut: 1 }),
    // yesterday and five days ago
    call(6, 1, { costMicroUsd: 50, tokensIn: 10, tokensOut: 2 }, 12),
    call(7, 5, {
      purpose: 'demo.coach',
      model: 'claude-sonnet-5-5',
      costMicroUsd: 1000,
      tokensIn: 400,
      tokensOut: 80,
    }),
    // 29 days ago is the first day of the default 30 days; 30 and 40 days ago are outside it (40
    // days ago is also always before this month)
    call(9, 29, { costMicroUsd: 3, tokensIn: 1, tokensOut: 1 }),
    call(10, 30, { costMicroUsd: 5, tokensIn: 1, tokensOut: 1 }),
    call(8, 40, { costMicroUsd: 7, tokensIn: 1, tokensOut: 1 }),
  ];

  beforeAll(async () => {
    t = await createTestApp({ modules: [ai, demo] });
    const em = t.app.orm.em.fork();
    // Days as the database counts them (the day a daily cap counts), so the test holds in any month.
    const [now] = await em.execute<{ start: string; month: string }[]>(
      "select extract(epoch from date_trunc('day', now())) * 1000 as start, extract(epoch from date_trunc('month', now())) * 1000 as month",
    );
    todayStart = new Date(Number(now?.start));
    monthStart = new Date(Number(now?.month));
    const names = await em.execute<{ day: string }[]>(
      "select to_char(date_trunc('day', now()) - make_interval(days => d), 'YYYY-MM-DD') as day from generate_series(0, 90) d order by d",
    );
    day = (daysAgo) => names[daysAgo]?.day ?? '';
    await em.insertMany(AiCall, rows());
    await em.insert(AiProfile, {
      id: id(100),
      purpose: 'demo.title',
      versionNo: 2,
      state: 'published',
      runtime: 'direct',
      candidates: [{ provider: 'anthropic', model: 'claude-haiku-5-5' }],
      choose: 'listed',
      instructions: 'v1',
      limits: limits(150),
      publishedBy: 'someone',
      publishedAt: new Date(),
      createdAt: new Date(),
    });
  });
  afterAll(async () => t?.close());

  it('sums today, this month and every dimension over the last 30 days', async () => {
    const body = await usage();
    // Today: calls 1–5, the capped call too (a call at no cost).
    expect(body.today).toEqual({ calls: 5, costMicroUsd: 611, tokensIn: 193, tokensOut: 36 });
    // This month: today's calls, and the earlier ones that fall in the month; never the 40-day-old one.
    const inMonth = rows().filter((r) => r.at >= monthStart);
    expect(body.thisMonth).toEqual({
      calls: inMonth.length,
      costMicroUsd: inMonth.reduce((sum, r) => sum + r.costMicroUsd, 0),
      tokensIn: inMonth.reduce((sum, r) => sum + r.tokensIn, 0),
      tokensOut: inMonth.reduce((sum, r) => sum + r.tokensOut, 0),
    });
    expect(inMonth.map((r) => r.id)).not.toContain(id(8));
    // The last 30 days: calls 1–7 and 9; not the calls 30 and 40 days ago.
    expect(body.byPurpose).toEqual([
      {
        purpose: 'demo.coach',
        class: 'learner',
        calls: 4,
        costMicroUsd: 1500,
        tokensIn: 550,
        tokensOut: 110,
      },
      {
        purpose: 'demo.title',
        class: 'authoring',
        calls: 3,
        costMicroUsd: 153,
        tokensIn: 51,
        tokensOut: 8,
      },
      { purpose: 'gone.away', class: '', calls: 1, costMicroUsd: 11, tokensIn: 3, tokensOut: 1 },
    ]);
    expect(body.byClass).toEqual([
      { class: 'learner', calls: 4, costMicroUsd: 1500, tokensIn: 550, tokensOut: 110 },
      { class: 'authoring', calls: 3, costMicroUsd: 153, tokensIn: 51, tokensOut: 8 },
      { class: '', calls: 1, costMicroUsd: 11, tokensIn: 3, tokensOut: 1 },
    ]);
    expect(body.byProvider).toEqual([
      { provider: 'anthropic', calls: 7, costMicroUsd: 1564, tokensIn: 564, tokensOut: 114 },
      { provider: 'google-vertex', calls: 1, costMicroUsd: 100, tokensIn: 40, tokensOut: 5 },
    ]);
    expect(body.byModel).toEqual([
      {
        provider: 'anthropic',
        model: 'claude-sonnet-5-5',
        calls: 1,
        costMicroUsd: 1000,
        tokensIn: 400,
        tokensOut: 80,
      },
      {
        provider: 'anthropic',
        model: 'claude-haiku-5-5',
        calls: 6,
        costMicroUsd: 564,
        tokensIn: 164,
        tokensOut: 34,
      },
      {
        provider: 'google-vertex',
        model: 'gemini-3-flash',
        calls: 1,
        costMicroUsd: 100,
        tokensIn: 40,
        tokensOut: 5,
      },
    ]);
  });

  it('gives one entry per day, oldest first and ending today, with zeros between', async () => {
    const { byDay } = await usage();
    expect(byDay).toHaveLength(30);
    expect(byDay[29]).toEqual({
      day: day(0),
      calls: 5,
      costMicroUsd: 611,
      tokensIn: 193,
      tokensOut: 36,
    });
    expect(byDay[28]).toEqual({
      day: day(1),
      calls: 1,
      costMicroUsd: 50,
      tokensIn: 10,
      tokensOut: 2,
    });
    expect(byDay[24]).toEqual({
      day: day(5),
      calls: 1,
      costMicroUsd: 1000,
      tokensIn: 400,
      tokensOut: 80,
    });
    expect(byDay[0]).toEqual({
      day: day(29),
      calls: 1,
      costMicroUsd: 3,
      tokensIn: 1,
      tokensOut: 1,
    });
    expect(byDay.filter((d) => d.calls > 0).map((d) => d.day)).toEqual([
      day(29),
      day(5),
      day(1),
      day(0),
    ]);
    expect(byDay.filter((d) => d.calls === 0).every((d) => d.costMicroUsd === 0)).toBe(true);
  });

  it('takes the period from `days`: today alone, or far enough back for the oldest call', async () => {
    const one = await usage('?days=1');
    expect(one.byDay).toEqual([
      { day: day(0), calls: 5, costMicroUsd: 611, tokensIn: 193, tokensOut: 36 },
    ]);
    expect(one.byPurpose.map((r: { purpose: string }) => r.purpose)).toEqual([
      'demo.coach',
      'demo.title',
      'gone.away',
    ]);
    expect(one.byPurpose[0]).toMatchObject({ purpose: 'demo.coach', calls: 3, costMicroUsd: 500 });

    const long = await usage('?days=90');
    expect(long.byDay).toHaveLength(90);
    expect(long.byDay[49]).toMatchObject({ day: day(40), calls: 1, costMicroUsd: 7 });
    expect(long.byDay[59]).toMatchObject({ day: day(30), calls: 1, costMicroUsd: 5 });
    expect(long.byProvider[0]).toMatchObject({
      provider: 'anthropic',
      calls: 9,
      costMicroUsd: 1576,
    });
    // "Today" and "this month" don't move with the period.
    expect(long.today).toEqual((await usage()).today);
    expect(long.thisMonth).toEqual((await usage()).thisMonth);

    expect((await get('/v1/admin/ai/usage?days=0')).statusCode).toBe(400);
    expect((await get('/v1/admin/ai/usage?days=91')).statusCode).toBe(400);
  });

  it('puts each purpose that has a daily cap beside what it spent today', async () => {
    const { caps } = await usage();
    // demo.coach: its starting profile's cap; demo.title: the published profile's; demo.free and
    // the purpose nobody declares any more: none.
    expect(caps).toEqual([
      { purpose: 'demo.coach', capMicroUsd: 500, spentTodayMicroUsd: 500 },
      { purpose: 'demo.title', capMicroUsd: 150, spentTodayMicroUsd: 100 },
    ]);
  });

  it('is for the Owner only', async () => {
    expect((await get('/v1/admin/ai/usage', as(['support']))).statusCode).toBe(403);
    expect((await get('/v1/admin/ai/usage', {} as typeof owner)).statusCode).toBe(401);
  });
});

describe('AI › Usage and costs with no calls', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [ai, demo] });
  });
  afterAll(async () => t?.close());

  it('answers zeros, the days of the period and no breakdowns; a cap shows nothing spent', async () => {
    const body = (await t.server.inject({ url: '/v1/admin/ai/usage', headers: owner })).json();
    expect(body).toMatchObject({
      today: ZERO,
      thisMonth: ZERO,
      byPurpose: [],
      byClass: [],
      byProvider: [],
      byModel: [],
      caps: [{ purpose: 'demo.coach', capMicroUsd: 500, spentTodayMicroUsd: 0 }],
    });
    expect(body.byDay).toHaveLength(30);
    expect(body.byDay.every((d: typeof ZERO) => d.calls === 0 && d.costMicroUsd === 0)).toBe(true);
  });
});
