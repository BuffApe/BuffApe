import { type InferEntity, uuidv7 } from '@buffcore/db';
import { defineModule, type PurposeDef } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { choose, lacks, needsOf, restAfter } from './choose.ts';
import type { AiConfig, Candidate, ProfileSpec } from './config.ts';
import { AiCall } from './entities.ts';
import { blank } from './loop.ts';
import { aiModule, run } from './manifest.ts';
import type { CatalogModel } from './models.ts';

// Which candidates a call tries and in what order: `cheapest` from prices and the purpose's mean
// tokens, `fastest` from logged times, and only those that can do what the call needs.

const say = (key: string, more: Partial<PurposeDef> = {}): PurposeDef => ({
  key,
  class: 'authoring',
  kind: 'call',
  instructions: { v1: 'Say something short.' },
  ...more,
});

const PURPOSES = {
  cheap: say('demo.cheap'),
  fast: say('demo.fast'),
  search: say('demo.search', { research: true }),
  searchOnly: say('demo.search_only', { research: true }),
};

const demo = defineModule({
  key: 'demo',
  description: 'A product module with one purpose per way of choosing.',
  purposes: Object.values(PURPOSES),
});

const claude = (model: string): Candidate => ({ provider: 'anthropic', model });

const profile = (
  choice: ProfileSpec['choose'],
  candidates: ProfileSpec['candidates'],
): ProfileSpec => ({
  runtime: 'direct',
  candidates,
  choose: choice,
  instructions: 'v1',
  limits: { maxOutputTokens: 100, timeoutMs: 4000 },
});

// X is cheap to read and dear to write, Y the other way round; Z has no price.
const [X, Y, Z] = [claude('model-x'), claude('model-y'), claude('model-z')];
const [P, Q, R] = [claude('model-p'), claude('model-q'), claude('model-r')];

const config: AiConfig = {
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: {
    'demo.cheap': profile('cheapest', [Z, X, Y]),
    'demo.fast': profile('fastest', [P, Q, R]),
    // Haiku can't search; Sonnet can.
    'demo.search': profile('listed', [claude('claude-haiku-5-5'), claude('claude-sonnet-5-5')]),
    'demo.search_only': profile('listed', [claude('claude-haiku-5-5')]),
  },
  prices: { 'model-x': { input: 1, output: 10 }, 'model-y': { input: 5, output: 1 } },
  fixtures: Object.fromEntries(Object.values(PURPOSES).map((p) => [p.key, [{ output: 'Done.' }]])),
};

const HOUR = 3_600_000;

describe('choosing candidates', () => {
  let t: TestApp;
  const order = async (purpose: PurposeDef) => {
    const spec = config.profiles[purpose.key] as ProfileSpec;
    const choice = await choose(t.app.ctx(), config, purpose, spec, []);
    return choice.candidates.map((c) => c.model);
  };
  /** A logged call of the purpose's: ok, now, unless the fields say otherwise. */
  const seed = (...calls: Partial<InferEntity<typeof AiCall>>[]) =>
    t.app.orm.em.fork().insertMany(
      AiCall,
      calls.map((fields) => ({
        ...{ id: uuidv7(), at: new Date(), profileVersion: 1, runtime: 'direct' },
        ...{ provider: 'anthropic', status: 'ok' as const, fallbackUsed: false, locale: 'en' },
        ...{ tokensIn: 0, tokensOut: 0, costMicroUsd: 0, latencyMs: 100, purpose: '', model: '' },
        ...{ input: null, output: null, steps: null, requestId: null, personRef: null },
        ...{ refs: null, error: null, checks: null },
        ...fields,
      })),
    );
  const ran = async (purpose: string) => {
    const { callId } = await run(t.app.ctx(), { purpose, input: {} });
    return (await t.app.orm.em.fork().findOneOrFail(AiCall, { id: callId })).model;
  };

  beforeAll(async () => {
    t = await createTestApp({ modules: [aiModule(config), demo] });
  });
  afterAll(async () => t?.close());

  it("orders cheapest by price times the purpose's mean tokens over 7 days; no price comes last", async () => {
    // No calls yet: as many tokens in as out, so Y (5 + 1) before X (1 + 10).
    expect(await order(PURPOSES.cheap)).toEqual(['model-y', 'model-x', 'model-z']);
    expect(await ran('demo.cheap')).toBe('model-y');
    const purpose = 'demo.cheap';
    await t.app.orm.em.fork().nativeDelete(AiCall, { purpose });
    await seed(
      // Mostly reading: X costs 1000 × 1 + 10 × 10, Y 1000 × 5 + 10 × 1.
      { purpose, model: 'model-y', tokensIn: 900, tokensOut: 5 },
      { purpose, model: 'model-x', tokensIn: 1100, tokensOut: 15 },
      // Not counted: a failed call, one 8 days ago, another purpose's.
      { purpose, model: 'model-x', tokensIn: 10, tokensOut: 100_000, status: 'error' },
      {
        purpose,
        model: 'model-x',
        tokensIn: 10,
        tokensOut: 100_000,
        at: new Date(Date.now() - 192 * HOUR),
      },
      { purpose: 'demo.fast', model: 'model-x', tokensIn: 10, tokensOut: 100_000 },
    );
    expect(await order(PURPOSES.cheap)).toEqual(['model-x', 'model-y', 'model-z']);
    expect(await ran('demo.cheap')).toBe('model-x');
  });

  it("orders fastest by the median time of each model's ok calls over 24 hours; none, listed", async () => {
    expect(await order(PURPOSES.fast)).toEqual(['model-p', 'model-q', 'model-r']);
    const purpose = 'demo.fast';
    await seed(
      ...[900, 1000, 1100].map((latencyMs) => ({ purpose, model: 'model-p', latencyMs })),
      ...[200, 300, 400].map((latencyMs) => ({ purpose, model: 'model-q', latencyMs })),
      // Not counted: P's quick failures, and R's call two days ago.
      ...[1, 1, 1, 1].map((latencyMs) => ({
        purpose,
        model: 'model-p',
        latencyMs,
        status: 'error' as const,
      })),
      { purpose, model: 'model-r', latencyMs: 10, at: new Date(Date.now() - 48 * HOUR) },
    );
    expect(await order(PURPOSES.fast)).toEqual(['model-q', 'model-p', 'model-r']);
    expect(await ran('demo.fast')).toBe('model-q');
  });

  it("skips a candidate that can't do what the call needs, and refuses when none can", async () => {
    expect(await ran('demo.search')).toBe('claude-sonnet-5-5');
    await expect(run(t.app.ctx(), { purpose: 'demo.search_only', input: {} })).rejects.toThrow(
      "demo.search_only: refused (claude-haiku-5-5 can't search the web)",
    );
  });

  it('needs tools when the call passes any, typed output with a schema, search for research', () => {
    const typed = say('demo.typed', { output: z.object({ title: z.string() }), research: true });
    expect(needsOf(say('demo.plain'), undefined)).toEqual([]);
    expect(needsOf(say('demo.plain'), {})).toEqual([]);
    expect(needsOf(typed, { look_up: {} })).toEqual(['tools', 'output', 'search']);
  });

  it('reads what a model can do from the catalog, and trusts a model the catalog lacks', () => {
    const catalog: CatalogModel[] = [
      { provider: 'anthropic', model: 'model-text', prices: { input: 1, output: 1 }, supports: [] },
    ];
    expect(lacks(claude('model-text'), ['tools', 'output'], catalog)).toEqual(['tools', 'output']);
    expect(lacks(claude('model-new'), ['tools', 'output'], catalog)).toEqual([]);
    expect(lacks(claude('claude-haiku-5-5'), ['tools', 'output', 'search'])).toEqual(['search']);
  });

  it('rests after a rate limit; after a server error only while another candidate can run', async () => {
    const failed = (httpStatus?: number) => ({
      ...blank('error'),
      ...(httpStatus ? { httpStatus } : {}),
    });
    /** The candidates a call would still try, in order. */
    const tried = async (...candidates: Candidate[]) => {
      const spec = profile('listed', candidates as unknown as ProfileSpec['candidates']);
      const choice = await choose(t.app.ctx(), config, PURPOSES.cheap, spec, []);
      return choice.candidates.map((c) => c.model);
    };
    // A rate limit rests even the only candidate.
    const alone = claude('model-limited');
    restAfter(t.app, failed(429), alone, [alone]);
    expect(await tried(alone)).toEqual([]);
    // A server error rests a candidate only while another can still run: never the last one.
    const last = claude('model-down');
    restAfter(t.app, failed(503), last, [last]);
    expect(await tried(last)).toEqual(['model-down']);
    const [first, second] = [claude('model-down-1'), claude('model-down-2')];
    restAfter(t.app, failed(503), first, [first, second]);
    restAfter(t.app, failed(500), second, [first, second]);
    expect(await tried(first, second)).toEqual(['model-down-2']);
    // Any other failure never rests.
    const [bad, broken] = [claude('model-bad'), claude('model-broken')];
    restAfter(t.app, failed(400), bad, [bad, broken]);
    restAfter(t.app, failed(), broken, [bad, broken]);
    expect(await tried(bad, broken)).toEqual(['model-bad', 'model-broken']);
  });
});
