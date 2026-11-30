// Generation runs: start (audited) with an estimate, the run job up to review, cancel, provenance,
// and the migration. Fixtures only: the AI answers from `aiModule({ fixtures })`.
import { migrateDown, migrateUp, runSeeds } from '@buffcore/db';
import { type Actor, defineModule } from '@buffcore/server';
import { actAs, createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { aiModule } from '../ai/manifest.ts';
import { defineTool } from '../ai/tools.ts';
import audit from '../audit/manifest.ts';
import { contentKinds } from '../content/index.ts';
import content from '../content/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import inbox from '../inbox/manifest.ts';
import { generatedItems } from './config.ts';
import { generationModule } from './manifest.ts';

const MODEL = 'claude-haiku-5-5';
const Tip = z.object({ text: z.string().min(1).max(200) });
const TipInput = z.object({ topic: z.string().min(1), count: z.number().int().min(1).max(10) });

/** A product's module: the `tip` and `hint` kinds, and their generate purposes. */
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  contributes: [
    contentKinds.add({
      tip: {
        schema: Tip,
        checks: {
          no_links: (tip) =>
            (tip as { text: string }).text.includes('http') ? 'has a link' : undefined,
        },
      },
      hint: { schema: Tip },
      note: { schema: Tip },
    }),
  ],
  purposes: ['tip', 'hint', 'note'].map((kind) => ({
    key: `content.generate.${kind}`,
    class: 'authoring',
    kind: 'call' as const,
    instructions: { v1: 'Write the items the input asks for.' },
    output: generatedItems(Tip),
  })),
});

/** What the `stall` tool does while a hint is generated: the cancel test sets it. */
let onStall: () => Promise<void> = async () => {};
const stall = defineTool({
  description: 'Looks something up, slowly.',
  input: z.object({}),
  run: async () => {
    await onStall();
    return { found: true };
  },
});

const profile = {
  runtime: 'direct' as const,
  candidates: [{ provider: 'anthropic' as const, model: MODEL }] as const,
  instructions: 'v1',
  limits: { maxOutputTokens: 800, timeoutMs: 8000 },
};

const ai = aiModule({
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: {
    ...Object.fromEntries(['tip', 'hint', 'note'].map((k) => [`content.generate.${k}`, profile])),
    'content.qa': profile,
  },
  prices: { [MODEL]: { input: 1, output: 5 } },
  fixtures: {
    'content.generate.tip': [
      {
        output: {
          items: [
            { key: 'count-by-tens', content: { text: 'Count by tens.' } },
            { key: 'see-more', content: { text: 'See http://example.com for more.' } },
          ],
        },
        usage: { inputTokens: 1000, outputTokens: 200 },
      },
    ],
    'content.generate.hint': [
      {
        toolCalls: [{ tool: 'stall', input: {} }],
        output: { items: [{ key: 'late', content: { text: 'Too late.' } }] },
      },
    ],
    // Not the output schema: the purpose's call fails its check.
    'content.generate.note': [{ output: { items: 'none' } }],
    // AI QA passes everything here, at no cost (qa.test.ts covers it).
    'content.qa': [{ output: { passed: true, reasons: [] } }],
  },
});

const generation = generationModule({
  kinds: {
    tip: { purpose: 'content.generate.tip', input: TipInput },
    hint: { purpose: 'content.generate.hint', input: z.object({}), tools: { stall } },
    note: { purpose: 'content.generate.note', input: z.object({}) },
  },
  qa: { class: 'authoring', instructions: { v1: 'Check each item.' } },
});

const ownerActor: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
const owner = actAs(ownerActor);

describe('generation runs', () => {
  let t: TestApp;
  const call = (method: 'GET' | 'POST', url: string, payload?: object) =>
    t.server.inject({ method, url, headers: owner, ...(payload ? { payload } : {}) });
  const ok = async (method: 'GET' | 'POST', url: string, payload?: object) => {
    const res = await call(method, url, payload);
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const sql = <T>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<T[]>(query, params);
  const setState = async (setId: string) =>
    (await sql<{ state: string }>('select state from content_sets where id = ?', [setId]))[0]
      ?.state;
  const start = (kind: string, input: object, title = 'Tips') =>
    ok('POST', '/v1/admin/generation/runs', { kind, title, input });

  beforeAll(async () => {
    t = await createTestApp({
      modules: [identity, audit, inbox, content, testing, ai, generation],
      product: { features: ['ai', 'generation'] },
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('lists the kinds a run generates and refuses others, or input that misfits', async () => {
    expect((await ok('GET', '/v1/admin/generation/kinds')).items).toContainEqual({
      kind: 'tip',
      purpose: 'content.generate.tip',
    });
    const unknown = await call('POST', '/v1/admin/generation/runs', {
      kind: 'poem',
      title: 'Poems',
      input: {},
    });
    expect(unknown.json()).toMatchObject({ code: 'kind_not_generated' });
    const misfit = await call('POST', '/v1/admin/generation/runs', {
      kind: 'tip',
      title: 'Tips',
      input: { topic: 'tens' },
    });
    expect(misfit.statusCode).toBe(400);
    expect(misfit.json().details.issues[0].path).toBe('body/input/count');
  });

  it('runs a set of tips to review: drafts with their checks, its cost, the inbox item; start is audited', async () => {
    expect((await ok('GET', '/v1/admin/generation/estimate?kind=tip')).estimate).toBeNull();

    const started = await start('tip', { topic: 'tens', count: 2 });
    expect(started).toMatchObject({
      kind: 'tip',
      purpose: 'content.generate.tip',
      status: 'queued',
      startedBy: MINIMAL.owner.id,
      input: { topic: 'tens', count: 2 },
      estimateMicroUsd: null,
      items: [],
    });
    expect(started.displayId).toMatch(/^GR-/);
    // The run holds its new set: no hand edit gets in.
    expect(await setState(started.setId)).toBe('qa');
    const audited = await sql<{ action: string; actor_id: string }>(
      `select action, actor_id from audit_log where action = 'generation.start_run'`,
    );
    expect(audited).toEqual([{ action: 'generation.start_run', actor_id: MINIMAL.owner.id }]);

    await drainJobs(t.app);
    const run = await ok('GET', `/v1/admin/generation/runs/${started.id}`);
    expect(run).toMatchObject({ status: 'done', itemCount: 2, error: null, setTitle: 'Tips' });
    // 1000 tokens in at $1/M, 200 out at $5/M; "see-more" regenerates twice, as linked as ever.
    expect(run.costMicroUsd).toBe(6000);
    expect(run.items.map((i: { key: string }) => i.key)).toEqual(['count-by-tens', 'see-more']);
    expect(run.items[1]).toMatchObject({ checks: { no_links: 'has a link' }, result: 'flagged' });
    expect(run.items[0]).toMatchObject({ checks: { no_links: null }, result: 'passed' });

    // The set went to review with one inbox item; its drafts are the run's, not hand edits.
    expect(await setState(run.setId)).toBe('in_review');
    const set = await ok('GET', `/v1/admin/content/sets/${run.setId}`);
    expect(set.versions).toHaveLength(2);
    for (const v of set.versions) expect(v).toMatchObject({ runId: run.id, editedByHand: false });
    const reviews = await sql<{ status: string }>('select status from inbox_items where ref = ?', [
      `content_set:${run.setId}`,
    ]);
    expect(reviews).toEqual([{ status: 'open' }]);

    const listed = await ok('GET', '/v1/admin/generation/runs?kind=tip');
    expect(listed.items[0]).toMatchObject({ id: run.id, status: 'done', costMicroUsd: 6000 });
    // A generate call's mean cost plus a QA call's (free here), from 3 and 1 calls.
    expect((await ok('GET', '/v1/admin/generation/estimate?kind=tip')).estimate).toMatchObject({
      costMicroUsd: 2000,
      calls: 4,
    });
  });

  it('opens provenance from a version: the run, its purpose, model and cost, who started it and approved', async () => {
    const [run] = (await ok('GET', '/v1/admin/generation/runs?kind=tip')).items;
    const detail = await ok('GET', `/v1/admin/generation/runs/${run.id}`);
    await ok('POST', `/v1/admin/content/sets/${run.setId}/publish`);

    const versionId = detail.items[0].versionId;
    const provenance = await ok('GET', `/v1/admin/generation/provenance/${versionId}`);
    expect(provenance).toMatchObject({
      versionId,
      kind: 'tip',
      key: 'count-by-tens',
      state: 'published',
      editedByHand: false,
      checks: { no_links: null },
      run: {
        id: run.id,
        displayId: run.displayId,
        purpose: 'content.generate.tip',
        status: 'done',
        costMicroUsd: 6000,
        startedBy: MINIMAL.owner.id,
      },
      calls: [
        {
          purpose: 'content.generate.tip',
          provider: 'anthropic',
          model: MODEL,
          calls: 3,
          costMicroUsd: 6000,
        },
        { purpose: 'content.qa', provider: 'anthropic', model: MODEL, calls: 1, costMicroUsd: 0 },
      ],
      set: { id: run.setId, title: 'Tips', state: 'published' },
      approvedBy: MINIMAL.owner.id,
    });
    expect(provenance.publishedAt).not.toBeNull();

    // A version a person wrote has no run.
    const item = await ok('POST', '/v1/admin/content/items', {
      kind: 'tip',
      key: 'by-hand',
      locale: 'en',
      content: { text: 'Written by a person.' },
    });
    const byHand = await ok('GET', `/v1/admin/generation/provenance/${item.versions[0].id}`);
    expect(byHand).toMatchObject({ run: null, calls: [], set: null, editedByHand: true });
  });

  it("drafts new versions of existing items, and fails rather than touch another set's draft", async () => {
    const second = await start('tip', { topic: 'tens', count: 2 }, 'Tips again');
    await drainJobs(t.app);
    const run = await ok('GET', `/v1/admin/generation/runs/${second.id}`);
    expect(run).toMatchObject({ status: 'done', itemCount: 2 });
    const item = await ok('GET', `/v1/admin/content/items/${run.items[0].itemId}`);
    expect(item.versions.map((v: { versionNo: number }) => v.versionNo)).toEqual([2, 1]);

    // Its drafts are in its set, still in review: a third run may not take them.
    const third = await start('tip', { topic: 'tens', count: 2 }, 'Tips once more');
    await expect(drainJobs(t.app)).rejects.toThrow('has a draft in another set');
    const failed = await ok('GET', `/v1/admin/generation/runs/${third.id}`);
    expect(failed).toMatchObject({ status: 'failed', itemCount: 0 });
    expect(failed.error).toContain('has a draft in another set');
    expect(await setState(third.setId)).toBe('drafting');
    expect(await setState(run.setId)).toBe('in_review');
    await ok('POST', `/v1/admin/content/sets/${run.setId}/send-back`, { note: 'Later' });
  });

  it('cancels a queued run before its first AI call, and a cancelled run stays cancelled', async () => {
    const run = await start('tip', { topic: 'fives', count: 1 }, 'Never run');
    const cancelled = await ok('POST', `/v1/admin/generation/runs/${run.id}/cancel`);
    expect(cancelled).toMatchObject({ status: 'cancelled', costMicroUsd: 0 });
    expect(cancelled.endedAt).not.toBeNull();
    expect(await setState(run.setId)).toBe('drafting');

    await drainJobs(t.app);
    const calls = await sql(`select id from ai_calls where refs->>'run' = ?`, [run.id]);
    expect(calls).toEqual([]);
    expect((await ok('GET', `/v1/admin/generation/runs/${run.id}`)).status).toBe('cancelled');
    const again = await call('POST', `/v1/admin/generation/runs/${run.id}/cancel`);
    expect(again.json()).toMatchObject({ code: 'run_ended' });
  });

  it('stops a call under way when cancelled, and writes nothing', async () => {
    const run = await start('hint', {}, 'Hints');
    onStall = async () => {
      await ok('POST', `/v1/admin/generation/runs/${run.id}/cancel`);
      await new Promise((resolve) => setTimeout(resolve, 1500)); // the run looks every second
    };
    await drainJobs(t.app);
    onStall = async () => {};

    const ended = await ok('GET', `/v1/admin/generation/runs/${run.id}`);
    expect(ended.error).toBeNull();
    expect(ended).toMatchObject({ status: 'cancelled', itemCount: 0, items: [] });
    expect(await setState(run.setId)).toBe('drafting');
    const calls = await sql<{ status: string }>(
      `select status from ai_calls where refs->>'run' = ?`,
      [run.id],
    );
    expect(calls).toEqual([{ status: 'aborted' }]);
  });

  it('records a run whose AI fails, and lets go of its set', async () => {
    const run = await start('note', {}, 'Notes');
    await drainJobs(t.app);
    const ended = await ok('GET', `/v1/admin/generation/runs/${run.id}`);
    expect(ended.status).toBe('failed');
    expect(ended.error).toContain('content.generate.note');
    expect(await setState(run.setId)).toBe('drafting');
  });

  it('round-trips its migration', async () => {
    const em = t.app.orm.em.fork();
    const exists = async () =>
      (await em.execute<{ t: string | null }[]>(`select to_regclass('generation_runs') as t`))[0]
        ?.t;
    const redo = async () =>
      (
        await em.execute<{ n: number }[]>(
          `select count(*)::int as n from information_schema.columns
           where table_name = 'generation_runs' and column_name = 'redo'`,
        )
      )[0]?.n;
    expect(await migrateDown(em, t.app.migrationSets())).toBe('generation/0002-redo');
    expect(await redo()).toBe(0);
    expect(await migrateDown(em, t.app.migrationSets())).toBe('generation/0001-init');
    expect(await exists()).toBeNull();
    expect(await migrateUp(em, t.app.migrationSets())).toEqual([
      'generation/0001-init',
      'generation/0002-redo',
    ]);
    expect(await exists()).toBe('generation_runs');
    expect(await redo()).toBe(1);
  });
});
