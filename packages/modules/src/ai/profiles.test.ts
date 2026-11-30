import { migrateDown, migrateUp, uuidv7 } from '@buffcore/db';
import { type Ctx, defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AiConfig, ProfileSpec } from './config.ts';
import { AiCall, AiProfile } from './entities.ts';
import { aiModule, run } from './manifest.ts';
import { profileFor } from './profiles.ts';

const demo = defineModule({
  key: 'demo',
  description: 'A product module with one AI purpose.',
  purposes: [{ key: 'demo.greet', class: 'authoring', kind: 'call', instructions: { v1: 'Hi.' } }],
});

const claude = (model: string) => ({ provider: 'anthropic', model }) as const;

const profile = (model: string, second?: string): ProfileSpec => ({
  runtime: 'direct',
  candidates: second ? [claude(model), claude(second)] : [claude(model)],
  instructions: 'v1',
  limits: { maxOutputTokens: 100, timeoutMs: 4000 },
});

const config: AiConfig = {
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: { 'demo.greet': profile('claude-a-1') },
  fixtures: { 'demo.greet': [{ output: 'Hello.' }] },
};

/** The same context with a few environment values changed. */
const withEnv = (ctx: Ctx, env: Partial<Ctx['app']['env']>): Ctx => ({
  ...ctx,
  app: { ...ctx.app, env: { ...ctx.app.env, ...env } },
});

describe('ai profiles', () => {
  let t: TestApp;
  const purpose = demo.purposes?.[0];
  const versions = () =>
    t.app.orm.em
      .fork()
      .find(AiProfile, { purpose: 'demo.greet' }, { orderBy: { versionNo: 'asc' } });

  beforeAll(async () => {
    t = await createTestApp({ modules: [aiModule(config), demo] });
  });
  afterAll(async () => t?.close());

  it('outside production, publishes a starting profile changed in code as the next version', async () => {
    const first = await run(t.app.ctx(), { purpose: 'demo.greet', input: {} });
    const again = await run(t.app.ctx(), { purpose: 'demo.greet', input: {} });
    config.profiles['demo.greet'] = profile('claude-b-2', 'claude-a-1');
    const changed = await run(t.app.ctx(), { purpose: 'demo.greet', input: {} });
    const rows = await t.app.orm.em
      .fork()
      .find(AiCall, { id: { $in: [first.callId, again.callId, changed.callId] } });
    expect(rows.map((r) => [r.profileVersion, r.model]).sort()).toEqual([
      [1, 'claude-a-1'],
      [1, 'claude-a-1'],
      [2, 'claude-b-2'],
    ]);
    expect((await versions()).map((v) => [v.versionNo, v.state, v.candidates, v.choose])).toEqual([
      [1, 'previous', [claude('claude-a-1')], 'listed'],
      [2, 'published', [claude('claude-b-2'), claude('claude-a-1')], 'listed'],
    ]);
    // Read back from the database, the same profile is not a change.
    await run(t.app.ctx(), { purpose: 'demo.greet', input: {} });
    expect(await versions()).toHaveLength(2);
  });

  it('in production, keeps the published profile whatever the code says', async () => {
    config.profiles['demo.greet'] = profile('claude-c-3');
    const ctx = withEnv(t.app.ctx(), { APE_ENV: 'production' });
    expect(purpose && (await profileFor(ctx, config, purpose))).toMatchObject({
      version: 2,
      spec: { candidates: [claude('claude-b-2'), claude('claude-a-1')] },
    });
  });

  it('lets evals pass a profile override only with APE_ALLOW_LIVE_AI=1, never in production', async () => {
    const override = profile('claude-eval-9');
    const options = { purpose: 'demo.greet', input: {}, profile: override };
    await expect(run(t.app.ctx(), options)).rejects.toThrow(/APE_ALLOW_LIVE_AI=1/);
    const evals = withEnv(t.app.ctx(), { APE_ALLOW_LIVE_AI: true });
    const result = await run(evals, options);
    const call = await t.app.orm.em.fork().findOneOrFail(AiCall, { id: result.callId });
    expect(call).toMatchObject({ profileVersion: 0, model: 'claude-eval-9' });
    const production = withEnv(evals, { APE_ENV: 'production' });
    await expect(run(production, options)).rejects.toThrow(/APE_ALLOW_LIVE_AI=1/);
  });

  it("keeps a choice made in the console until the code's starting profile changes", async () => {
    config.profiles['demo.greet'] = profile('claude-b-2', 'claude-a-1');
    const em = t.app.orm.em.fork();
    const add = (versionNo: number, state: 'draft' | 'published', model: string) =>
      em.insert(AiProfile, {
        ...{ id: uuidv7(), purpose: 'demo.greet', versionNo, state, runtime: 'direct' },
        ...{ candidates: [claude(model)], choose: 'listed', instructions: 'v1' },
        limits: { maxOutputTokens: 100, timeoutMs: 4000 },
        ...(state === 'published' ? { publishedBy: 'o1', publishedAt: new Date() } : {}),
        createdAt: new Date(),
      });
    // An operator publishes version 3 (as AI › Profiles will).
    await em.nativeUpdate(
      AiProfile,
      { purpose: 'demo.greet', versionNo: 2 },
      { state: 'previous' },
    );
    await add(3, 'published', 'claude-d-4');
    const kept = await run(t.app.ctx(), { purpose: 'demo.greet', input: {} });
    expect(await t.app.orm.em.fork().findOneOrFail(AiCall, { id: kept.callId })).toMatchObject({
      profileVersion: 3,
      model: 'claude-d-4',
    });
    // A draft waits as version 4; the code changes: its profile is published after the draft.
    await add(4, 'draft', 'claude-draft-1');
    config.profiles['demo.greet'] = profile('claude-e-5');
    const changed = await run(t.app.ctx(), { purpose: 'demo.greet', input: {} });
    await run(t.app.ctx(), { purpose: 'demo.greet', input: {} });
    expect(await t.app.orm.em.fork().findOneOrFail(AiCall, { id: changed.callId })).toMatchObject({
      profileVersion: 5,
      model: 'claude-e-5',
    });
    expect((await versions()).map((v) => [v.versionNo, v.state, v.publishedBy])).toEqual([
      [1, 'previous', 'starting profile'],
      [2, 'previous', 'starting profile'],
      [3, 'previous', 'o1'],
      [4, 'draft', null],
      [5, 'published', 'starting profile'],
    ]);
  });

  it('turns candidates back into provider, model and fallback, and up again', async () => {
    const em = t.app.orm.em.fork();
    const limits = { maxOutputTokens: 100, timeoutMs: 4000 };
    const rows = () =>
      em.execute<Record<string, unknown>[]>(
        "select * from ai_profiles where purpose = 'demo.moved' order by version_no",
      );
    const add = (versionNo: number, choose: 'listed' | 'cheapest', models: readonly string[]) =>
      em.insert(AiProfile, {
        ...{ id: uuidv7(), purpose: 'demo.moved', versionNo, state: 'previous' },
        ...{ runtime: 'direct', choose, instructions: 'v1', limits, createdAt: new Date() },
        candidates: models.map(claude),
      });
    await add(1, 'listed', ['claude-a-1']);
    await add(2, 'listed', ['claude-a-1', 'claude-b-2']);
    await add(3, 'cheapest', ['claude-a-1', 'claude-b-2', 'claude-c-3']);
    expect(await migrateDown(em, t.app.migrationSets())).toBe('ai/0005-drafts');
    expect(await migrateDown(em, t.app.migrationSets())).toBe('ai/0004-candidates');
    // The first candidate is the model; the second, a fallback with the profile's settings; a
    // third candidate and the choice are gone.
    const fallback = { ...claude('claude-b-2'), runtime: 'direct', instructions: 'v1', limits };
    const down = await rows();
    expect(down.map((r) => [r.version_no, r.provider, r.model, r.fallback])).toEqual([
      [1, 'anthropic', 'claude-a-1', null],
      [2, 'anthropic', 'claude-a-1', fallback],
      [3, 'anthropic', 'claude-a-1', fallback],
    ]);
    expect(down[0]).not.toHaveProperty('candidates');
    // A row written before candidates, with a fallback on its own limits.
    await em.execute(
      `insert into ai_profiles (id, purpose, version_no, state, runtime, provider, model, instructions, limits, fallback, created_at)
       values (?, 'demo.moved', 4, 'previous', 'direct', 'anthropic', 'claude-old-1', 'v1', ?, ?, now())`,
      [
        uuidv7(),
        JSON.stringify(limits),
        JSON.stringify({
          ...fallback,
          model: 'claude-old-2',
          limits: { maxOutputTokens: 9, timeoutMs: 1 },
        }),
      ],
    );
    expect(await migrateUp(em, t.app.migrationSets())).toEqual([
      'ai/0004-candidates',
      'ai/0005-drafts',
    ]);
    const up = await rows();
    expect(up.map((r) => [r.version_no, r.candidates, r.choose])).toEqual([
      [1, [claude('claude-a-1')], 'listed'],
      [2, [claude('claude-a-1'), claude('claude-b-2')], 'listed'],
      [3, [claude('claude-a-1'), claude('claude-b-2')], 'listed'],
      [4, [claude('claude-old-1'), claude('claude-old-2')], 'listed'],
    ]);
    expect(up[0]).not.toHaveProperty('provider');
    expect(up[0]).not.toHaveProperty('fallback');
  });

  it('indexes calls by their run, and drops the index on the way down', async () => {
    const em = t.app.orm.em.fork();
    const indexed = async () =>
      (
        await em.execute<{ n: number }[]>(
          "select count(*)::int as n from pg_indexes where indexname = 'ai_calls_run_index'",
        )
      )[0]?.n;
    expect(await indexed()).toBe(1);
    // A run's calls are found through the index (a test table is too small to need it).
    const plan = await em.transactional(async (tx) => {
      await tx.execute('set local enable_seqscan = off');
      return tx.execute<{ 'QUERY PLAN': string }[]>(
        "explain select id from ai_calls where refs->>'run' = 'r1'",
      );
    });
    expect(plan.map((r) => r['QUERY PLAN']).join(' ')).toContain('ai_calls_run_index');
    expect(await migrateDown(em, t.app.migrationSets())).toBe('ai/0005-drafts');
    expect(await migrateDown(em, t.app.migrationSets())).toBe('ai/0004-candidates');
    expect(await indexed()).toBe(0);
    expect(await migrateUp(em, t.app.migrationSets())).toEqual([
      'ai/0004-candidates',
      'ai/0005-drafts',
    ]);
    expect(await indexed()).toBe(1);
  });
});
