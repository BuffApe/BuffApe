// The daily cap's alert: one per purpose and day in Inbox › Alerts, closed by the next day's first
// call or a new profile version.
import type { InferEntity } from '@buffcore/db';
import { defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { InboxItem } from '../inbox/entities.ts';
import inbox from '../inbox/manifest.ts';
import { capRef } from './cap-alert.ts';
import type { ProfileSpec } from './config.ts';
import { saveDraft } from './drafts.ts';
import { aiModule, run } from './manifest.ts';
import { publishDraft } from './publish.ts';

const MODEL = 'claude-haiku-5-5';
const KEYS = ['demo.once', 'demo.race', 'demo.days', 'demo.still', 'demo.version'] as const;

const demo = defineModule({
  key: 'demo',
  description: 'A product module with capped AI purposes.',
  purposes: KEYS.map((key) => ({
    key,
    class: 'authoring',
    kind: 'call' as const,
    instructions: { v1: 'x' },
    fallback: () => 'capped',
  })),
});

const profile = (cap: number): ProfileSpec => ({
  runtime: 'direct',
  candidates: [{ provider: 'anthropic', model: MODEL }],
  instructions: 'v1',
  limits: { maxOutputTokens: 100, timeoutMs: 4000, dailyCapMicroUsd: cap },
});

const ai = aiModule({
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: Object.fromEntries(KEYS.map((key) => [key, profile(1)])),
  prices: { [MODEL]: { input: 1, output: 5 } },
  // Each call costs more than the cap of 1: the first answers, the rest are capped.
  fixtures: Object.fromEntries(
    KEYS.map((key) => [key, [{ output: 'spent', usage: { inputTokens: 10, outputTokens: 10 } }]]),
  ),
});

type Item = InferEntity<typeof InboxItem>;

describe('the daily cap alert', () => {
  let t: TestApp;
  const owner = { kind: 'operator' as const, id: '00000000-0000-7000-8000-000000000001' };
  const call = (purpose: string, input: Record<string, unknown> = {}) =>
    run(t.app.ctx(), { purpose, input });
  const alerts = (purpose: string): Promise<Item[]> =>
    t.app.orm.em.fork().find(InboxItem, { ref: capRef(purpose) }, { orderBy: { id: 'asc' } });
  /** Moves the purpose's spend and its open alert to yesterday, as the next day finds them. */
  const yesterday = async (purpose: string, calls = true) => {
    const em = t.app.orm.em.fork();
    if (calls) {
      await em.execute(`update ai_calls set at = at - interval '1 day' where purpose = ?`, [
        purpose,
      ]);
    }
    await em.execute(
      `update inbox_items set detail = jsonb_set(detail, '{day}', to_jsonb(to_char(date_trunc('day', now()) - interval '1 day', 'YYYY-MM-DD')))
       where ref = ? and status = 'open'`,
      [capRef(purpose)],
    );
  };

  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, inbox, ai, demo] });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('opens one alert when a purpose reaches its cap, not one per call; it says the purpose and the day only', async () => {
    expect((await call('demo.once')).status).toBe('ok');
    expect(await alerts('demo.once')).toEqual([]);
    for (let i = 0; i < 3; i++) {
      expect((await call('demo.once', { note: 'secret words' })).status).toBe('capped');
    }
    const [alert, ...more] = await alerts('demo.once');
    expect(more).toEqual([]);
    const [today] = await t.app.orm.em
      .fork()
      .execute<{ day: string }[]>("select to_char(date_trunc('day', now()), 'YYYY-MM-DD') as day");
    const day = today?.day;
    expect(alert).toMatchObject({
      kind: 'alert',
      status: 'open',
      subject: `Daily cost cap reached: demo.once, ${day}`,
      detail: { type: 'daily_cap', purpose: 'demo.once', day, capMicroUsd: 1 },
    });
    expect(JSON.stringify(alert)).not.toContain('secret');
  });

  it('opens one alert when calls reach the cap at once', async () => {
    expect((await call('demo.race')).status).toBe('ok');
    const results = await Promise.all(Array.from({ length: 6 }, () => call('demo.race')));
    expect(results.map((r) => r.status)).toEqual(Array(6).fill('capped'));
    expect(await alerts('demo.race')).toHaveLength(1);
  });

  it("closes by itself at the next day's first call", async () => {
    await call('demo.days');
    await call('demo.days');
    expect(await alerts('demo.days')).toMatchObject([{ status: 'open' }]);
    await yesterday('demo.days');
    expect((await call('demo.days')).status).toBe('ok');
    expect(await alerts('demo.days')).toMatchObject([
      { status: 'resolved', resolution: 'next_day', resolvedBy: 'system' },
    ]);
    // Capped again that day: the day's own alert.
    expect((await call('demo.days')).status).toBe('capped');
    expect(await alerts('demo.days')).toMatchObject([{ status: 'resolved' }, { status: 'open' }]);
  });

  it("still capped the next day: yesterday's alert closes and the day's opens", async () => {
    await call('demo.still');
    await call('demo.still');
    await yesterday('demo.still', false);
    expect((await call('demo.still')).status).toBe('capped');
    const [old, today] = await alerts('demo.still');
    expect(old).toMatchObject({ status: 'resolved', resolution: 'next_day' });
    expect(today).toMatchObject({ status: 'open' });
    expect(today?.detail.day).not.toBe(old?.detail.day);
  });

  it('closes when a new profile version is published', async () => {
    await call('demo.version');
    await call('demo.version');
    expect(await alerts('demo.version')).toMatchObject([{ status: 'open' }]);
    const ctx = t.app.ctx({ actor: { ...owner, roles: ['owner'] } });
    const { candidates, instructions, runtime, limits } = profile(1_000_000);
    await saveDraft(ctx, 'demo.version', {
      runtime,
      candidates: [...candidates],
      choose: 'listed',
      instructions,
      limits,
    });
    await publishDraft(ctx, 'demo.version');
    expect(await alerts('demo.version')).toMatchObject([
      { status: 'resolved', resolution: 'new_version' },
    ]);
    expect((await call('demo.version')).status).toBe('ok');
    expect(await alerts('demo.version')).toHaveLength(1);
  });
});
