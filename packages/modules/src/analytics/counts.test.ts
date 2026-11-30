// Analytics' counts over seeded events and sessions: people active today, this week and this month
// by the product's activity events (a profile counts once whichever actor names it; operators,
// anonymous visitors and other events never count), people by the language of their latest
// activity, live sessions and their minutes (previews left out), and no sessions without
// `realtime`. The route is the Owner's and offered to machines. Made-up IDs only.
import { defineProduct, type Feature } from '@buffcore/config';
import { uuidv7 } from '@buffcore/db';
import type { Actor } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { buffcoreModules } from '../index.ts';
import { defineRealtime } from '../realtime/config.ts';
import { analyticsCounts, analyticsDays } from './counts.ts';

const NOW = new Date('2026-06-15T12:00:00Z');
const at = (daysAgo: number, time = '10:00') =>
  new Date(new Date(`2026-06-15T${time}:00Z`).getTime() - daysAgo * 86_400_000);
const day = (daysAgo: number) => at(daysAgo).toISOString().slice(0, 10);

const OWNER: Actor = { kind: 'operator', id: uuidv7(), roles: ['owner'] };

const realtime = defineRealtime({ path: '/v1/live/ws', messages: [], ticketSeconds: 60 });
async function app(features: Feature[]) {
  const product = { buffcore: '0.6.0', features };
  const modules = buffcoreModules(
    defineProduct({ name: 't', platforms: ['web'], locales: ['en'], ...product }),
    { realtime },
  );
  const settings = { analytics: { activity: ['app_opened', 'lesson_done'] } };
  return createTestApp({ modules: [...modules], product, settings });
}

type Seed = {
  name?: string;
  daysAgo: number;
  kind?: string;
  id?: string;
  profile?: string;
  locale?: string;
};
async function seedEvents(t: TestApp, rows: Seed[]) {
  for (const r of rows)
    await t.app.orm.em.fork().execute(
      `insert into events (id, name, at, received_at, actor_kind, actor_id, subject_type,
         subject_id, surface, app_version, platform, locale, props)
       values (?, ?, ?, ?, ?, ?, ?, ?, 'app', '1.0.0', 'web', ?, '{}')`,
      [
        uuidv7(),
        r.name ?? 'app_opened',
        at(r.daysAgo),
        NOW,
        r.kind ?? 'member',
        r.id ?? uuidv7(),
        r.profile ? 'profile' : null,
        r.profile ?? null,
        r.locale ?? 'en',
      ],
    );
}
async function seedSession(t: TestApp, daysAgo: number, minutes: number | null, preview = false) {
  const start = at(daysAgo);
  const end = minutes === null ? null : new Date(start.getTime() + minutes * 60_000);
  await t.app.orm.em
    .fork()
    .execute(
      'insert into rt_sessions (id, user_id, preview, started_at, ended_at) values (?, ?, ?, ?, ?)',
      [uuidv7(), uuidv7(), preview, start, end],
    );
}

describe('analytics', () => {
  let live: TestApp;
  let plain: TestApp;
  const member = uuidv7();
  const profile = uuidv7();

  beforeAll(async () => {
    [live, plain] = await Promise.all([
      app(['realtime', 'analytics', 'mcp-server']),
      app(['analytics', 'mcp-server']),
    ]);
    await seedEvents(live, [
      { daysAgo: 0, id: member },
      { daysAgo: 3, id: member },
      // One child: through a device today, as the profile two days ago. Counted once.
      { daysAgo: 0, kind: 'device', profile, locale: 'es-US' },
      { daysAgo: 2, kind: 'profile', id: profile, profile, locale: 'es' },
      { daysAgo: 6, name: 'lesson_done', locale: 'es' },
      { daysAgo: 7 },
      { daysAgo: 10 },
      { daysAgo: 40 },
      // Never counted: another event, an operator, an anonymous visitor, after now.
      { daysAgo: 0, name: 'member_signed_in' },
      { daysAgo: 0, kind: 'operator' },
      { daysAgo: 0, kind: 'system', id: 'anonymous' },
      { daysAgo: -1 },
    ]);
    await seedSession(live, 0, 20);
    await seedSession(live, 0, null);
    await seedSession(live, 3, 30.3);
    await seedSession(live, 0, 60, true);
    await seedSession(live, 31, 15);
  });
  afterAll(async () => {
    for (const t of [live, plain].filter(Boolean)) {
      await closeAuth(t.app);
      await t.close();
    }
  });

  it('counts the 30 UTC days up to today', () => {
    const days = analyticsDays(NOW);
    expect(days).toHaveLength(30);
    expect([days[0], days[29]]).toEqual([day(29), day(0)]);
  });

  it('counts people active today, this week and this month by the activity events', async () => {
    const counts = await analyticsCounts(live.app.ctx(), NOW);
    expect(counts).toMatchObject({ from: day(29), to: day(0) });
    expect(counts.activity).toEqual(['app_opened', 'lesson_done']);
    const { daily, ...totals } = counts.active;
    expect(totals).toEqual({ day: 2, week: 3, month: 5 });
    const busy = daily.filter((d) => d.value > 0);
    expect(busy).toEqual([
      { day: day(10), value: 1 },
      { day: day(7), value: 1 },
      { day: day(6), value: 1 },
      { day: day(3), value: 1 },
      { day: day(2), value: 1 },
      { day: day(0), value: 2 },
    ]);
    expect(daily).toHaveLength(30);
  });

  it('counts people by the language of their latest activity, most first', async () => {
    const { languages } = await analyticsCounts(live.app.ctx(), NOW);
    expect(languages).toEqual([
      { locale: 'en', people: 3 },
      { locale: 'es', people: 1 },
      { locale: 'es-US', people: 1 },
    ]);
  });

  it('counts live sessions and their ended minutes by the day they started, previews left out', async () => {
    const { sessions } = await analyticsCounts(live.app.ctx(), NOW);
    expect(sessions).toMatchObject({ count: 3, minutes: 50 });
    const busy = (xs: { day: string; value: number }[]) => xs.filter((d) => d.value > 0);
    expect(busy(sessions?.daily ?? [])).toEqual([
      { day: day(3), value: 1 },
      { day: day(0), value: 2 },
    ]);
    expect(busy(sessions?.dailyMinutes ?? [])).toEqual([
      { day: day(3), value: 30 },
      { day: day(0), value: 20 },
    ]);
  });

  it('has no sessions without realtime, and is zero with nothing recorded', async () => {
    const counts = await analyticsCounts(plain.app.ctx(), NOW);
    expect(counts.sessions).toBeNull();
    expect(counts.active).toMatchObject({ day: 0, week: 0, month: 0 });
    expect(counts.languages).toEqual([]);
  });

  it("is the Owner's, and offered to an MCP client", async () => {
    const get = (actor: Actor) =>
      plain.server.inject({ url: '/v1/admin/analytics', headers: actAs(actor) });
    const answer = await get(OWNER);
    expect(answer.statusCode).toBe(200);
    expect(answer.json()).toMatchObject({
      sessions: null,
      activity: ['app_opened', 'lesson_done'],
    });
    expect((await get({ ...OWNER, via: 'mcp', credentialId: uuidv7() })).statusCode).toBe(200);
    expect((await get({ ...OWNER, roles: ['support'] })).statusCode).toBe(403);
  });
});
