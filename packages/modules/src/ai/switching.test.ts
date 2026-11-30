// Switching profiles (AI › Profiles): drafts, replay comparisons on the worker, publish and roll
// back. Owner only, every write audited with who. Fixtures only; the made-up purposes are a call
// (`demo.title`), a call whose class carries personal data (`demo.ask`) and an agent (`demo.solve`).
import { uuidv7 } from '@buffcore/db';
import { defineModule } from '@buffcore/server';
import { actAs, createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import inbox from '../inbox/manifest.ts';
import type { AiConfig } from './config.ts';
import { AiCall, AiProfile } from './entities.ts';
import { aiModule, run } from './manifest.ts';
import { NOT_AVAILABLE } from './replay.ts';
import { defineTool } from './tools.ts';

const OWNER = '01928c6e-0000-7000-8000-00000000000a';
const SUPPORT = '01928c6e-0000-7000-8000-00000000000b';
const as = (id: string, roles: string[], locale?: string) =>
  actAs({ kind: 'operator', id, roles, ...(locale ? { locale } : {}) });
const owner = as(OWNER, ['owner']);

const haiku = { provider: 'anthropic', model: 'claude-haiku-5-5' } as const;
const flash = { provider: 'google-vertex', model: 'gemini-3.6-flash' } as const;
const luna = { provider: 'openai', model: 'gpt-6-luna' } as const;
const limits = { maxOutputTokens: 100, timeoutMs: 4000 };

/** The product's real tool: a replay must never run it. */
let ran = 0;
const lookup = defineTool({
  description: 'Looks a word up.',
  input: z.object({ q: z.string() }),
  run: ({ q }) => {
    ran += 1;
    return { found: q };
  },
});

const demo = defineModule({
  key: 'demo',
  description: 'A product module with three AI purposes.',
  purposes: [
    {
      key: 'demo.title',
      class: 'authoring',
      kind: 'call',
      instructions: { v1: 'Title it.', v2: 'Title it shortly.' },
      check: (output) => (String(output).length > 40 ? 'too long' : undefined),
      fallback: () => 'Note',
    },
    { key: 'demo.ask', class: 'learner', kind: 'call', instructions: { v1: 'Answer.' } },
    { key: 'demo.solve', class: 'authoring', kind: 'agent', instructions: { v1: 'Solve.' } },
  ],
});

const starting = {
  runtime: 'direct' as const,
  candidates: [haiku] as const,
  instructions: 'v1',
  limits,
};

const config: AiConfig = {
  classes: {
    authoring: { providers: ['anthropic', 'google-vertex'], developmentProviders: ['openai'] },
    learner: { providers: ['anthropic'], personal: true },
  },
  profiles: {
    'demo.title': starting,
    'demo.ask': starting,
    'demo.solve': { ...starting, limits: { ...limits, maxSteps: 3 } },
  },
  fixtures: {
    'demo.title': [
      { when: { body: 'long' }, output: 'A title far too long to pass the purpose check' },
      {
        toolCalls: [{ tool: 'lookup', input: { q: 'a' } }],
        output: 'A title',
        usage: { inputTokens: 100, outputTokens: 10 },
      },
    ],
    'demo.ask': [{ output: 'An answer.' }],
    'demo.solve': [
      {
        toolSteps: [
          [{ tool: 'lookup', input: { q: 'a' } }],
          [{ tool: 'lookup', input: { q: 'z' } }],
        ],
        output: 'Solved.',
      },
    ],
  },
  testSets: {
    'demo.ask': {
      en: [{ input: { question: 'What is on my list?' } }, { input: { question: 'When is it?' } }],
      es: [{ input: { question: '¿Qué hay en mi lista?' } }],
    },
    'demo.solve': {
      en: [
        {
          input: { task: 'one' },
          tools: [{ tool: 'lookup', input: { q: 'a' }, output: { found: 'on record' } }],
        },
      ],
    },
  },
};

/** A draft's body: the starting profile with these changes. */
const spec = (changes: Record<string, unknown> = {}) => ({
  runtime: 'direct',
  candidates: [haiku],
  choose: 'listed',
  instructions: 'v1',
  limits,
  ...changes,
});

describe('switching AI profiles', () => {
  let t: TestApp;
  const base = '/v1/admin/ai/profiles';
  type Method = 'GET' | 'PUT' | 'POST' | 'DELETE';
  const call = (method: Method, url: string, payload?: object, headers = owner) =>
    t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const ok = async (method: Method, url: string, payload?: object) => {
    const res = await call(method, url, payload);
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const refused = async (method: Method, url: string, payload?: object) => {
    const res = await call(method, url, payload);
    expect(res.statusCode, res.body).toBe(409);
    return res.json().code as string;
  };
  const sql = <T>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<T[]>(query, params);
  const replayCalls = (replayId: string) =>
    t.app.orm.em.fork().find(AiCall, { refs: { replay: replayId } }, { orderBy: { id: 'asc' } });
  const audited = (purpose: string) =>
    sql<{ action: string; actor_id: string }>(
      `select action, actor_id from audit_log
       where object_type = 'purpose' and object_id = ? and result = 'ok' order by at`,
      [purpose],
    );
  const titleNow = async () => {
    const result = await run(t.app.ctx(), { purpose: 'demo.title', input: { body: 'Now' } });
    return t.app.orm.em.fork().findOneOrFail(AiCall, { id: result.callId });
  };

  beforeAll(async () => {
    // The inbox (core): publishing closes the purpose's cap alert.
    t = await createTestApp({ modules: [identity, audit, inbox, aiModule(config), demo] });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('lists every purpose with its published version, saving a starting profile as version 1', async () => {
    const { items } = await ok('GET', base);
    expect(
      items.map((p: Record<string, unknown> & { published: Record<string, unknown> }) => [
        ...[p.purpose, p.kind, p.class, p.personal, p.hasDraft],
        ...[p.published.version, p.published.state, p.published.by],
      ]),
    ).toEqual([
      ['demo.ask', 'call', 'learner', true, false, 1, 'published', null],
      ['demo.solve', 'agent', 'authoring', false, false, 1, 'published', null],
      ['demo.title', 'call', 'authoring', false, false, 1, 'published', null],
    ]);
    expect(items[2].published).toMatchObject({ candidates: [haiku], choose: 'listed', limits });
  });

  it('answers only the Owner', async () => {
    const support = as(SUPPORT, ['support']);
    const title = `${base}/demo.title`;
    const routes: [Method, string, object?][] = [
      ['GET', base],
      ['GET', title],
      ['GET', `${title}/draft`],
      ['PUT', `${title}/draft`, spec()],
      ['DELETE', `${title}/draft`],
      ['POST', `${title}/draft/replay`],
      ['GET', `${title}/draft/replay`],
      ['POST', `${title}/publish`],
      ['POST', `${title}/roll-back`, { version: 1 }],
    ];
    for (const [method, url, payload] of routes) {
      expect((await call(method, url, payload, support)).statusCode, `${method} ${url}`).toBe(403);
    }
    expect((await call('GET', `${base}/demo.nothing`)).statusCode).toBe(404);
  });

  it('saves one draft as the next version beside the catalog, and discards it; writes audited with who', async () => {
    const page = await ok('PUT', `${base}/demo.title/draft`, spec({ candidates: [flash, haiku] }));
    expect(page.draft.draft).toMatchObject({ version: 2, state: 'draft', by: OWNER });
    expect(page.draft.published).toMatchObject({ version: 1, state: 'published', by: null });
    expect(page.draft).toMatchObject({ changes: ['candidates'], replay: null });
    expect(page.draft.class).toEqual({
      key: 'authoring',
      providers: ['anthropic', 'google-vertex'],
      personal: false,
    });
    expect(page.instructionVersions).toEqual(['v1', 'v2']);
    // OpenAI is allowed for authoring only outside production; no calls yet, so nothing measured.
    const model = (m: { model: string }) =>
      page.catalog.find((c: { model: string }) => c.model === m.model);
    expect(model(luna)).toMatchObject({
      developmentOnly: true,
      p50Ms: null,
      perCallMicroUsd: null,
    });
    expect(model(luna)).not.toHaveProperty('problem');
    expect(model(haiku)).not.toHaveProperty('developmentOnly');

    // Saved again, it stays version 2.
    const limitsToo = spec({
      candidates: [flash, haiku],
      limits: { ...limits, maxOutputTokens: 50 },
    });
    const again = await ok('PUT', `${base}/demo.title/draft`, limitsToo);
    expect(again.draft.draft.version).toBe(2);
    expect(again.draft.changes).toEqual(['candidates', 'limits']);
    expect(
      (await ok('GET', `${base}/demo.title`)).versions.map((v: { state: string }) => v.state),
    ).toEqual(['draft', 'published']);

    expect(await ok('DELETE', `${base}/demo.title/draft`)).toEqual({ ok: true });
    expect((await call('GET', `${base}/demo.title/draft`)).statusCode).toBe(404);
    expect((await call('DELETE', `${base}/demo.title/draft`)).statusCode).toBe(404);
    expect(await audited('demo.title')).toEqual([
      { action: 'ai.save_profile_draft', actor_id: OWNER },
      { action: 'ai.save_profile_draft', actor_id: OWNER },
      { action: 'ai.discard_profile_draft', actor_id: OWNER },
    ]);
  });

  it('shows why a model can not be chosen for a class carrying personal data, and what calls cost', async () => {
    await run(t.app.ctx(), { purpose: 'demo.ask', input: { question: 'A logged question' } });
    const page = await ok(
      'PUT',
      `${base}/demo.ask/draft`,
      spec({ limits: { ...limits, timeoutMs: 5000 } }),
    );
    const fit = (m: { model: string }) =>
      page.catalog.find((c: { model: string }) => c.model === m.model);
    expect(fit(luna).problem).toBe('not_cleared');
    expect(fit(flash).problem).toBe('not_cleared');
    expect(fit(haiku)).not.toHaveProperty('problem');
    // One ok call on haiku: its time is measured, and every model is priced at the mean tokens.
    expect(fit(haiku).p50Ms).toEqual(expect.any(Number));
    expect(fit(flash).p50Ms).toBeNull();
    expect(fit(flash).perCallMicroUsd).toEqual(expect.any(Number));
  });

  it('compares a draft on logged calls: the published side from the log, tools answering from the record and never running', async () => {
    // Logged calls: one with the real tool, the same input again, one failing its check, and one
    // whose tool call the draft's model won't repeat.
    await run(t.app.ctx(), {
      purpose: 'demo.title',
      input: { body: 'Groceries' },
      tools: { lookup },
    });
    await run(t.app.ctx(), {
      purpose: 'demo.title',
      input: { body: 'Groceries' },
      tools: { lookup },
    });
    await run(t.app.ctx(), { purpose: 'demo.title', input: { body: 'long' } });
    const old = uuidv7();
    await t.app.orm.em.fork().insert(AiCall, {
      ...{ id: old, at: new Date(), purpose: 'demo.title', profileVersion: 1, runtime: 'direct' },
      ...{ provider: 'anthropic', model: haiku.model, status: 'ok', fallbackUsed: false },
      ...{ locale: 'en', input: { body: 'Old' }, output: 'Old title', tokensIn: 50, tokensOut: 5 },
      steps: [
        {
          text: '',
          toolCalls: [{ tool: 'lookup', input: { q: 'old' }, output: { found: 'old' } }],
        },
      ],
      ...{ costMicroUsd: 75, latencyMs: 300 },
    });
    expect(ran).toBe(2);

    await ok('PUT', `${base}/demo.title/draft`, spec({ candidates: [flash, haiku] }));
    const started = await ok('POST', `${base}/demo.title/draft/replay`);
    expect(started).toMatchObject({
      by: OWNER,
      source: { kind: 'logged', count: 3 },
      status: 'running',
      done: 0,
      published: { version: 1, fromLog: 3 },
      draft: { version: 2, candidates: [flash, haiku], fromLog: 0 },
    });
    await drainJobs(t.app);

    const c = await ok('GET', `${base}/demo.title/draft/replay`);
    expect(c).toMatchObject({ purpose: 'demo.title', status: 'done', done: 3 });
    expect(c.published).toMatchObject({ passed: 2, failedChecks: 1, errors: 0, fromLog: 3 });
    expect(c.draft).toMatchObject({ passed: 2, failedChecks: 1, errors: 0, fromLog: 0 });
    expect(c.cases.map((k: { input: unknown }) => k.input)).toEqual([
      { body: 'Old' },
      { body: 'long' },
      { body: 'Groceries' },
    ]);
    expect(c.cases[0].published).toMatchObject({ output: 'Old title', fromLog: true, callId: old });
    expect(c.cases[0].draft).toMatchObject({
      status: 'ok',
      provider: 'google-vertex',
      fromLog: false,
    });
    expect(c.cases[1].draft).toMatchObject({ status: 'check_failed', error: 'too long' });

    // The real tool never ran: the draft's calls on version 2 got the record, or nothing.
    expect(ran).toBe(2);
    const rows = await replayCalls(c.id);
    expect(rows.map((r) => [r.profileVersion, r.model, r.refs?.case])).toEqual([
      [2, flash.model, old],
      [2, flash.model, c.cases[1].id],
      [2, flash.model, c.cases[2].id],
    ]);
    const tools = (row: (typeof rows)[number]) => row.steps?.flatMap((s) => s.toolCalls);
    expect(tools(rows[0] as (typeof rows)[number])).toEqual([
      { tool: 'lookup', input: { q: 'a' }, error: NOT_AVAILABLE },
    ]);
    expect(tools(rows[2] as (typeof rows)[number])).toEqual([
      { tool: 'lookup', input: { q: 'a' }, output: { found: 'a' } },
    ]);
    expect((await ok('GET', `${base}/demo.title/draft`)).draft.replay).toMatchObject({
      status: 'done',
      done: 3,
    });
  });

  it('replays a class carrying personal data only on its test set, in the reader’s language', async () => {
    const started = await ok('POST', `${base}/demo.ask/draft/replay`);
    expect(started.source).toEqual({ kind: 'testSet', locale: 'en', count: 2 });
    await drainJobs(t.app);
    const c = await ok('GET', `${base}/demo.ask/draft/replay`);
    expect(c.cases.map((k: { input: unknown }) => k.input)).toEqual([
      { question: 'What is on my list?' },
      { question: 'When is it?' },
    ]);
    expect(c).toMatchObject({
      done: 2,
      published: { fromLog: 0, passed: 2 },
      draft: { passed: 2 },
    });
    const inputs = (await replayCalls(c.id)).map((r) => r.input);
    expect(inputs).toHaveLength(4);
    expect(inputs).not.toContainEqual({ question: 'A logged question' });

    const spanish = as(OWNER, ['owner'], 'es');
    const es = await call('POST', `${base}/demo.ask/draft/replay`, undefined, spanish);
    expect(es.json().source).toEqual({ kind: 'testSet', locale: 'es', count: 1 });
    await drainJobs(t.app);

    // Without a test set it has nothing to compare on, though calls were logged.
    config.testSets = { 'demo.solve': config.testSets?.['demo.solve'] ?? {} };
    expect(await refused('POST', `${base}/demo.ask/draft/replay`)).toBe('replay_no_cases');
  });

  it('replays an agent on the worker with its tools answering from the test case', async () => {
    await ok(
      'PUT',
      `${base}/demo.solve/draft`,
      spec({ candidates: [flash], limits: { ...limits, maxSteps: 3 } }),
    );
    await ok('POST', `${base}/demo.solve/draft/replay`);
    await drainJobs(t.app);
    const c = await ok('GET', `${base}/demo.solve/draft/replay`);
    expect(c).toMatchObject({
      status: 'done',
      done: 1,
      draft: { passed: 1 },
      published: { passed: 1 },
    });
    expect(ran).toBe(2);
    for (const row of await replayCalls(c.id)) {
      expect(row.steps?.flatMap((s) => s.toolCalls)).toEqual([
        { tool: 'lookup', input: { q: 'a' }, output: { found: 'on record' } },
        { tool: 'lookup', input: { q: 'z' }, error: NOT_AVAILABLE },
      ]);
    }
  });

  it('stops a comparison whose draft changed before it ran', async () => {
    const started = await ok('POST', `${base}/demo.solve/draft/replay`);
    const changed = await ok(
      'PUT',
      `${base}/demo.solve/draft`,
      spec({ candidates: [haiku, flash], limits: { ...limits, maxSteps: 3 } }),
    );
    expect(changed.draft.replay).toBeNull();
    await drainJobs(t.app);
    expect(started.status).toBe('running');
    expect(await replayCalls(started.id)).toEqual([]);
    expect((await call('GET', `${base}/demo.solve/draft/replay`)).statusCode).toBe(404);
  });

  it('refuses to publish without a comparison, with a model the class does not clear, or unchanged', async () => {
    // Limits only: published without a comparison.
    const limitsOnly = await ok('POST', `${base}/demo.ask/publish`);
    expect(limitsOnly.versions[0]).toMatchObject({ version: 2, state: 'published', by: OWNER });

    await ok('PUT', `${base}/demo.ask/draft`, spec({ candidates: [flash] }));
    expect(await refused('POST', `${base}/demo.ask/draft/replay`)).toBe('profile_refused');
    const res = await call('POST', `${base}/demo.ask/publish`);
    expect(res.json()).toMatchObject({
      code: 'profile_refused',
      details: { problems: ['google-vertex is not cleared for the "learner" class'] },
    });

    await ok('PUT', `${base}/demo.ask/draft`, spec({ limits: { ...limits, timeoutMs: 5000 } }));
    expect(await refused('POST', `${base}/demo.ask/publish`)).toBe('draft_unchanged');

    await ok(
      'PUT',
      `${base}/demo.solve/draft`,
      spec({ candidates: [haiku, flash], limits: { ...limits, maxSteps: 3 } }),
    );
    expect(await refused('POST', `${base}/demo.solve/publish`)).toBe('replay_needed');
    expect((await call('POST', `${base}/demo.nothing/publish`)).statusCode).toBe(404);
  });

  it('publishes a compared draft: new calls use it, and the audit names who', async () => {
    expect(await titleNow()).toMatchObject({ profileVersion: 1, model: haiku.model });
    const history = await ok('POST', `${base}/demo.title/publish`);
    expect(
      history.versions.map((v: { version: number; state: string; by: string | null }) => [
        v.version,
        v.state,
        v.by,
      ]),
    ).toEqual([
      [2, 'published', OWNER],
      [1, 'previous', null],
    ]);
    expect(await titleNow()).toMatchObject({ profileVersion: 2, model: flash.model });
    expect((await audited('demo.title')).at(-1)).toEqual({
      action: 'ai.publish_profile',
      actor_id: OWNER,
    });
    // The comparison stays with the version it was published from.
    const row = await t.app.orm.em
      .fork()
      .findOneOrFail(AiProfile, { purpose: 'demo.title', versionNo: 2 });
    expect(row.replay?.status).toBe('done');
  });

  it('rolls back to the version published before, refusing one that no longer is', async () => {
    const back = await ok('POST', `${base}/demo.title/roll-back`, { version: 1 });
    expect(
      back.versions.map((v: { version: number; state: string; by: string | null }) => [
        v.version,
        v.state,
        v.by,
      ]),
    ).toEqual([
      [1, 'published', OWNER],
      [2, 'previous', OWNER],
    ]);
    expect(await titleNow()).toMatchObject({ profileVersion: 1, model: haiku.model });
    // Version 1 is live now: the one before it is version 2.
    expect(await refused('POST', `${base}/demo.title/roll-back`, { version: 1 })).toBe(
      'roll_back_stale',
    );
    await ok('POST', `${base}/demo.title/roll-back`, { version: 2 });
    expect(await titleNow()).toMatchObject({ profileVersion: 2 });
    const actions = (await audited('demo.title')).filter(
      (a) => a.action === 'ai.roll_back_profile',
    );
    expect(actions).toEqual(Array(2).fill({ action: 'ai.roll_back_profile', actor_id: OWNER }));
  });

  it('refuses to roll back to a version whose model the class no longer clears', async () => {
    // Version 4 was live before version 2, on a model the class cleared then.
    await t.app.orm.em.fork().insert(AiProfile, {
      ...{ id: uuidv7(), purpose: 'demo.ask', versionNo: 4, state: 'previous', runtime: 'direct' },
      ...{ candidates: [flash], choose: 'listed', instructions: 'v1', limits },
      ...{ publishedBy: OWNER, publishedAt: new Date(), createdAt: new Date() },
    });
    expect(await refused('POST', `${base}/demo.ask/roll-back`, { version: 4 })).toBe(
      'profile_refused',
    );
    const { versions } = await ok('GET', `${base}/demo.ask`);
    expect(versions.find((v: { state: string }) => v.state === 'published').version).toBe(2);
  });
});
