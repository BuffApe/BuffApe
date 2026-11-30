// AI › Calls on the server: filters (a product's reference too), totals for the same filters,
// `streamed`, one call in full, an audited read only for a class with personal data, and the
// checks a product notes on a call.
import { type InferEntity, migrateDown, migrateUp } from '@buffcore/db';
import { type Ctx, defineModule } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import audit from '../audit/manifest.ts';
import { noteChecks } from './call.ts';
import { AiCall } from './entities.ts';
import { aiModule } from './manifest.ts';

const OWNER_ID = '01928c6e-0000-7000-8000-00000000000a';
const SESSION = '01928c6e-5000-7000-8000-000000000001';
const id = (n: number) => `01928c6e-6000-7000-8000-${String(n).padStart(12, '0')}`;

const demo = defineModule({
  key: 'demo',
  description: 'A product module with a personal purpose and an authoring one.',
  purposes: [
    { key: 'demo.coach', class: 'learner', kind: 'call', instructions: { v1: 'Coach.' } },
    { key: 'demo.title', class: 'authoring', kind: 'call', instructions: { v1: 'Title.' } },
  ],
});

const ai = aiModule({
  classes: {
    learner: { providers: ['anthropic'], personal: true },
    authoring: { providers: ['anthropic'] },
  },
  profiles: {},
});

const as = (roles: string[]) => actAs({ kind: 'operator', id: OWNER_ID, roles });
const owner = as(['owner']);

/** A logged call; the latencies 100…500 ms make the percentiles easy to check. */
function call(n: number, fields: Partial<InferEntity<typeof AiCall>> = {}) {
  return {
    id: id(n),
    at: new Date(Date.UTC(2026, 9, 12, 13, 0, n)),
    purpose: 'demo.title',
    profileVersion: 1,
    runtime: 'direct',
    provider: 'anthropic',
    model: 'claude-haiku-5-5',
    status: 'ok' as const,
    fallbackUsed: false,
    locale: 'en',
    input: { n },
    output: 'A title',
    steps: null,
    tokensIn: 10,
    tokensOut: 2,
    costMicroUsd: 20,
    latencyMs: n * 100,
    requestId: `req-${n}`,
    personRef: null,
    refs: null,
    error: null,
    checks: null,
    ...fields,
  };
}

describe('AI › Calls routes', () => {
  let t: TestApp;
  const get = (url: string, headers = owner) => t.server.inject({ url, headers });
  const audits = () =>
    t.app.orm.em
      .fork()
      .execute("select object_type, object_id from audit_log where action = 'ai.get_call'");

  beforeAll(async () => {
    t = await createTestApp({ modules: [audit, ai, demo] });
    await t.app.orm.em.fork().insertMany(AiCall, [
      call(1),
      call(2, { refs: { sessionId: SESSION }, status: 'killed', fallbackUsed: true }),
      call(3, {
        purpose: 'demo.coach',
        refs: { sessionId: SESSION, lessonId: 'lesson-1' },
        steps: [{ text: 'Try again.', toolCalls: [{ tool: 'hint', input: {}, output: 'h' }] }],
        status: 'timeout',
        fallbackUsed: true,
        requestId: 'req-pair',
      }),
      call(4, { purpose: 'demo.coach', steps: [], requestId: 'req-pair' }),
      call(5, { purpose: 'gone.away' }),
    ]);
  });
  afterAll(async () => t?.close());

  it('filters by a reference the product attached, and says which calls streamed', async () => {
    const all = (await get('/v1/admin/ai/calls')).json();
    expect(all.items.map((c: { id: string }) => c.id)).toEqual([5, 4, 3, 2, 1].map(id));
    const session = (await get(`/v1/admin/ai/calls?ref=${SESSION}`)).json();
    expect(session.items.map((c: { id: string; streamed: boolean }) => [c.id, c.streamed])).toEqual(
      [
        [id(3), true],
        [id(2), false],
      ],
    );
    const lesson = (await get('/v1/admin/ai/calls?ref=lesson-1&purpose=demo.coach')).json();
    expect(lesson.items.map((c: { id: string }) => c.id)).toEqual([id(3)]);
    expect((await get('/v1/admin/ai/calls?ref=nothing')).json().items).toEqual([]);
  });

  it('counts totals for the same filters, with null times when nothing matches', async () => {
    expect((await get('/v1/admin/ai/calls/totals')).json()).toEqual({
      calls: 5,
      costMicroUsd: 100,
      tokensIn: 50,
      tokensOut: 10,
      p50Ms: 300,
      p95Ms: 480,
    });
    expect((await get(`/v1/admin/ai/calls/totals?ref=${SESSION}&status=killed`)).json()).toEqual({
      calls: 1,
      costMicroUsd: 20,
      tokensIn: 10,
      tokensOut: 2,
      p50Ms: 200,
      p95Ms: 200,
    });
    expect((await get('/v1/admin/ai/calls/totals?purpose=none')).json()).toEqual({
      calls: 0,
      costMicroUsd: 0,
      tokensIn: 0,
      tokensOut: 0,
      p50Ms: null,
      p95Ms: null,
    });
  });

  it('opens a call with its steps and the other calls of its request; a personal class is audited', async () => {
    const res = (await get(`/v1/admin/ai/calls/${id(3)}`)).json();
    expect(res.call).toMatchObject({
      id: id(3),
      class: 'learner',
      streamed: true,
      input: { n: 3 },
      refs: { sessionId: SESSION, lessonId: 'lesson-1' },
      steps: [{ text: 'Try again.', toolCalls: [{ tool: 'hint', input: {}, output: 'h' }] }],
    });
    expect(res.sameRequest.map((c: { id: string }) => c.id)).toEqual([id(4)]);
    expect(res.audited).toBe(true);
    expect(await audits()).toEqual([{ object_type: 'call', object_id: id(3) }]);
  });

  it('does not audit a call whose class carries no personal data; an undeclared purpose is', async () => {
    const before = (await audits()).length;
    const title = (await get(`/v1/admin/ai/calls/${id(2)}`)).json();
    expect(title).toMatchObject({ audited: false, sameRequest: [], call: { class: 'authoring' } });
    expect((await audits()).length).toBe(before);
    const gone = (await get(`/v1/admin/ai/calls/${id(5)}`)).json();
    expect(gone).toMatchObject({ audited: true, call: { class: '' } });
    expect((await audits()).length).toBe(before + 1);
  });

  it('is for the Owner only, and answers not found for an unknown call', async () => {
    expect((await get(`/v1/admin/ai/calls/${id(3)}`, as(['support']))).statusCode).toBe(403);
    expect((await get('/v1/admin/ai/calls/totals', as(['support']))).statusCode).toBe(403);
    expect((await get(`/v1/admin/ai/calls/${id(9)}`)).statusCode).toBe(404);
  });

  it('shows the checks a product noted on a call, in order', async () => {
    const ctx = { app: t.app } as Ctx;
    const checks = async (n: number) =>
      (await get(`/v1/admin/ai/calls/${id(n)}`)).json().call.checks;
    expect(await checks(1)).toEqual([]);
    await noteChecks(
      ctx,
      id(1),
      { check: 'reveal', passed: false },
      { check: 'praise', passed: true },
    );
    await noteChecks(ctx, id(1), { check: 'copy.length', passed: true });
    await noteChecks(ctx, id(1));
    expect(await checks(1)).toEqual([
      { check: 'reveal', passed: false },
      { check: 'praise', passed: true },
      { check: 'copy.length', passed: true },
    ]);
    // A check is a short code, never text; and only a call that exists.
    await expect(noteChecks(ctx, id(1), { check: 'Sam said 12', passed: false })).rejects.toThrow(
      'short code',
    );
    await expect(noteChecks(ctx, id(9), { check: 'reveal', passed: true })).rejects.toThrow(
      'No AI call',
    );
    expect(await checks(1)).toHaveLength(3);
  });

  it('migrates the checks column down and up again', async () => {
    const em = t.app.orm.em.fork();
    const column = async () =>
      (
        await em.execute<{ n: number }[]>(
          "select count(*)::int as n from information_schema.columns where table_name = 'ai_calls' and column_name = 'checks'",
        )
      )[0]?.n;
    expect(await migrateDown(em, t.app.migrationSets())).toBe('ai/0005-drafts');
    expect(await migrateDown(em, t.app.migrationSets())).toBe('ai/0004-candidates');
    expect(await migrateDown(em, t.app.migrationSets())).toBe('ai/0003-call-checks');
    expect(await column()).toBe(0);
    expect(await migrateUp(em, t.app.migrationSets())).toEqual([
      'ai/0003-call-checks',
      'ai/0004-candidates',
      'ai/0005-drafts',
    ]);
    expect(await column()).toBe(1);
  });
});
