import { readdirSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import { ACTOR_KINDS, cursorQuery, page, zId } from './common.ts';
import { DEVICE_HEADER, PROFILE_HEADER } from './modules/devices.ts';
import { fillPath, type RouteDef, type RouteInput, type RouteOutput, route } from './route.ts';

const getThing = route({
  method: 'GET',
  path: '/v1/admin/things/:thingId',
  params: z.object({ thingId: zId }),
  response: z.object({ id: zId, name: z.string() }),
  roles: ['support'],
  name: 'get_thing',
  audit: 'sensitive-read',
});

describe('route', () => {
  it('keeps the declaration as written, with literal types', () => {
    expect(getThing.roles).toEqual(['support']);
    expectTypeOf(getThing.method).toEqualTypeOf<'GET'>();
    expectTypeOf<RouteInput<typeof getThing>['params']>().toEqualTypeOf<{ thingId: string }>();
    expectTypeOf<RouteOutput<typeof getThing>>().toEqualTypeOf<{ id: string; name: string }>();
  });

  it('fills path parameters and refuses missing ones', () => {
    expect(fillPath(getThing.path, { thingId: 'a b' })).toBe('/v1/admin/things/a%20b');
    expect(() => fillPath(getThing.path, {})).toThrow(/thingId/);
  });
});

describe('pagination', () => {
  it('defaults and bounds the limit', () => {
    expect(cursorQuery.parse({})).toEqual({ limit: 25 });
    expect(cursorQuery.parse({ limit: '10', cursor: 'abc' })).toEqual({ limit: 10, cursor: 'abc' });
    expect(cursorQuery.safeParse({ limit: '500' }).success).toBe(false);
  });

  it('wraps items with a next cursor', () => {
    const list = page(z.object({ n: z.number() }));
    expect(list.parse({ items: [{ n: 1 }], nextCursor: null }).items).toHaveLength(1);
  });

  it('accepts UUIDv7 ids', () => {
    expect(zId.safeParse('01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d').success).toBe(true);
    expect(zId.safeParse('not-an-id').success).toBe(false);
  });
});

describe('devices in profile mode', () => {
  it('name their headers as servers read them: lower case, under x-ape-', () => {
    for (const header of [DEVICE_HEADER, PROFILE_HEADER]) {
      expect(header).toBe(header.toLowerCase());
      expect(header).toMatch(/^x-ape-/);
    }
    expect(DEVICE_HEADER).not.toBe(PROFILE_HEADER);
  });

  it('are kinds the devices package adds, not the kernel, and a route opts in to them', () => {
    expect(ACTOR_KINDS).toEqual(['member', 'operator', 'agent', 'client', 'system']);
    const open = route({
      method: 'GET',
      path: '/v1/device',
      response: z.object({}),
      actors: ['device', 'profile'],
      name: 'get_device',
    });
    expect(open.actors).toEqual(['device', 'profile']);
  });
});

describe('generation', async () => {
  const { Provenance, QaReport, sendBackGenerationItem, startGenerationRun } = await import(
    './modules/generation.ts'
  );
  const id = '01928c6e-7000-7000-8000-000000000001';

  it('takes a start with a title and an input object', () => {
    const body = startGenerationRun.body;
    expect(body?.safeParse({ kind: 'tip', title: ' Tips ', input: { n: 2 } }).data).toEqual({
      kind: 'tip',
      title: 'Tips',
      input: { n: 2 },
    });
    expect(body?.safeParse({ kind: 'tip', title: '', input: {} }).success).toBe(false);
  });

  it('reads provenance without a run, for a version a person wrote', () => {
    const at = '2026-10-12T00:00:00.000Z';
    const version = {
      ...{ versionId: id, itemId: id, kind: 'tip', key: 'k', locale: 'en', versionNo: 1 },
      ...{ state: 'draft', createdBy: 'u', createdAt: at, editedByHand: true, checks: {} },
      ...{ qa: null, run: null, calls: [], set: null, approvedBy: null, approvedAt: null },
      publishedAt: null,
    };
    expect(Provenance.parse(version).run).toBeNull();
  });

  it('sends one item back only with a note', () => {
    const body = sendBackGenerationItem.body;
    expect(body.safeParse({ note: ' Shorter. ' }).data).toEqual({ note: 'Shorter.' });
    expect(body.safeParse({ note: ' ' }).success).toBe(false);
  });

  it("reads a QA report's items with their tries, and an unchecked one", () => {
    const item = { itemId: id, versionId: id, key: 'k', locale: 'en', checks: { length: null } };
    const reasons = [{ attempt: 1, check: 'length', text: 'too long' }];
    const report = QaReport.parse({
      setId: id,
      run: { id, displayId: 'GR-7K2M4P', status: 'done' },
      costMicroUsd: 600,
      items: [
        { ...item, qa: { passed: true, attempts: 2, reasons }, result: 'regenerated' },
        { ...item, qa: null, result: null, costMicroUsd: 0, note: null },
      ].map((i) => ({ costMicroUsd: 600, note: null, movedTo: null, ...i })),
    });
    expect(report.items.map((i) => i.result)).toEqual(['regenerated', null]);
    expect(QaReport.safeParse({ ...report, items: [{ ...item, result: 'failed' }] }).success).toBe(
      false,
    );
  });
});

/** Every route BuffCore declares, from each file in `modules/` (one route re-exported is one route). */
async function buffcoreRoutes(): Promise<RouteDef[]> {
  const dir = new URL('./modules/', import.meta.url);
  const routes = new Set<RouteDef>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
    const exports: Record<string, unknown> = await import(new URL(file, dir).href);
    for (const value of Object.values(exports)) {
      if (value && typeof value === 'object' && 'method' in value && 'response' in value) {
        routes.add(value as RouteDef);
      }
    }
  }
  return [...routes];
}

describe('actions', async () => {
  const routes = await buffcoreRoutes();

  it('are named in snake_case, verb first: the dial is `<module>.<name>`, the MCP tool `<module>_<name>`', () => {
    const actions = routes.filter((r) => r.action);
    expect(actions.length).toBeGreaterThan(20);
    for (const r of actions) expect(r.name, `${r.method} ${r.path}`).toMatch(/^[a-z]+(_[a-z]+)*$/);
  });

  it('keep the machine marks as written', () => {
    const offered = route({
      method: 'GET',
      path: '/v1/admin/things',
      response: z.object({}),
      name: 'list_things',
      mcp: true,
      carries: ['contact'],
    });
    expect(offered).toMatchObject({ name: 'list_things', mcp: true, carries: ['contact'] });
  });
});

describe('AI profiles', async () => {
  const { ReplayComparison, saveAiProfileDraft } = await import('./modules/ai-profiles.ts');
  const id = '01928c6e-7000-7000-8000-000000000001';
  const haiku = { provider: 'anthropic', model: 'claude-haiku-5-5' };
  const limits = { maxOutputTokens: 100, timeoutMs: 4000 };

  it('takes a draft of one to three models, with limits in bounds', () => {
    const body = saveAiProfileDraft.body;
    const draft = {
      runtime: 'direct',
      candidates: [haiku],
      choose: 'listed',
      instructions: 'v1',
      limits,
    };
    expect(body.safeParse(draft).success).toBe(true);
    expect(body.safeParse({ ...draft, candidates: [] }).success).toBe(false);
    expect(body.safeParse({ ...draft, candidates: Array(4).fill(haiku) }).success).toBe(false);
    expect(body.safeParse({ ...draft, limits: { ...limits, timeoutMs: 10 } }).success).toBe(false);
  });

  it("reads a comparison's answers with their call's status and checks", () => {
    const side = {
      ...{ version: 1, candidates: [haiku], choose: 'listed', passed: 1, failedChecks: 0 },
      ...{ errors: 0, costMicroUsd: 60, p50Ms: 500, fromLog: 1 },
    };
    const answer = {
      ...{ callId: id, status: 'ok', output: 'A title', error: null, provider: 'anthropic' },
      ...{ model: haiku.model, checks: [{ check: 'max_words', passed: true }] },
      ...{ costMicroUsd: 60, latencyMs: 500, fromLog: true },
    };
    const comparison = {
      ...{ id, purpose: 'notes.title', at: '2026-10-12T00:00:00.000Z', by: id },
      ...{ source: { kind: 'logged', count: 1 }, status: 'done', done: 1 },
      ...{ published: side, draft: { ...side, version: 2, fromLog: 0 } },
      cases: [{ id, locale: 'en', input: { body: 'Rice' }, published: answer, draft: null }],
    };
    expect(ReplayComparison.parse(comparison).cases[0]?.published?.status).toBe('ok');
    const unknown = { ...answer, status: 'maybe' };
    const bad = { ...comparison, cases: [{ ...comparison.cases[0], draft: unknown }] };
    expect(ReplayComparison.safeParse(bad).success).toBe(false);
  });
});
