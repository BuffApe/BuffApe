import { defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import inbox from '../inbox/manifest.ts';
import { AiInputRejected, AiUnavailable } from './call.ts';
import { type Provider, profileProblems } from './config.ts';
import { AiCall } from './entities.ts';
import { aiModule, run } from './manifest.ts';
import type { Runtime } from './runtimes.ts';

const MODEL = 'claude-haiku-5-5';

const demo = defineModule({
  key: 'demo',
  description: 'A product module with AI purposes.',
  purposes: [
    {
      key: 'demo.greet',
      class: 'authoring',
      kind: 'call',
      instructions: { v1: 'Greet the reader warmly in one sentence.' },
      fallback: () => 'Hello.',
    },
    {
      key: 'demo.summary',
      class: 'authoring',
      kind: 'call',
      instructions: { v1: 'Summarize the week.' },
      output: z.object({ sentence: z.string(), minutes: z.number() }),
    },
    { key: 'demo.child', class: 'child-facing', kind: 'call', instructions: { v1: 'Coach.' } },
    {
      key: 'demo.capped',
      class: 'authoring',
      kind: 'call',
      instructions: { v1: 'x' },
      fallback: () => 'capped',
    },
  ],
});

const ai = aiModule({
  classes: { authoring: { providers: ['anthropic'] }, 'child-facing': { providers: [] } },
  profiles: {
    'demo.greet': {
      runtime: 'direct',
      candidates: [{ provider: 'anthropic', model: MODEL }],
      instructions: 'v1',
      limits: { maxOutputTokens: 100, timeoutMs: 4000 },
    },
    'demo.summary': {
      runtime: 'direct',
      candidates: [{ provider: 'anthropic', model: MODEL }],
      instructions: 'v1',
      limits: { maxOutputTokens: 200, timeoutMs: 4000 },
    },
    'demo.child': {
      runtime: 'direct',
      candidates: [{ provider: 'anthropic', model: MODEL }],
      instructions: 'v1',
      limits: { maxOutputTokens: 100, timeoutMs: 4000 },
    },
    'demo.capped': {
      runtime: 'direct',
      candidates: [{ provider: 'anthropic', model: MODEL }],
      instructions: 'v1',
      limits: { maxOutputTokens: 100, timeoutMs: 4000, dailyCapMicroUsd: 1 },
    },
  },
  prices: { [MODEL]: { input: 1, output: 5 } },
  fixtures: {
    'demo.greet': [
      {
        when: { name: '{name}' },
        output: 'Hi {name}, welcome!',
        usage: { inputTokens: 40, outputTokens: 8 },
      },
    ],
    'demo.summary': [
      {
        when: { week: 1 },
        output: { sentence: '{name} practiced 3 times.', minutes: 45 },
        usage: { inputTokens: 100, outputTokens: 20 },
      },
      { when: { week: 2 }, output: { sentence: 'missing minutes' } },
    ],
    'demo.capped': [{ output: 'spent', usage: { inputTokens: 10, outputTokens: 10 } }],
  },
});

describe('ai', () => {
  let t: TestApp;
  beforeAll(async () => {
    // The inbox (core) holds the daily cap's alert.
    t = await createTestApp({ modules: [identity, inbox, ai, demo] });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('answers from fixtures and logs every call with its cost, profile version and language', async () => {
    const ctx = t.app.ctx({ locale: 'es-US' });
    const result = await run<string>(ctx, {
      purpose: 'demo.greet',
      input: { name: '{name}' },
      personId: 'p1',
    });
    expect(result).toMatchObject({
      output: 'Hi {name}, welcome!',
      status: 'ok',
      fallbackUsed: false,
    });
    const call = await t.app.orm.em.fork().findOneOrFail(AiCall, { id: result.callId });
    expect(call).toMatchObject({
      purpose: 'demo.greet',
      profileVersion: 1,
      model: MODEL,
      locale: 'es-US',
      tokensIn: 40,
      tokensOut: 8,
    });
    expect(Number(call.costMicroUsd)).toBe(40 * 1 + 8 * 5);
    expect(call.personRef).toMatch(/^[0-9a-f]{32}$/);
  });

  it('falls back when there is no fixture, and throws when the purpose has no fallback', async () => {
    const ctx = t.app.ctx();
    const greet = await run(ctx, { purpose: 'demo.greet', input: { name: 'someone else' } });
    expect(greet).toMatchObject({ output: 'Hello.', status: 'error', fallbackUsed: true });
    await expect(run(ctx, { purpose: 'demo.summary', input: { week: 9 } })).rejects.toThrow(
      AiUnavailable,
    );
  });

  it('validates structured output against the schema', async () => {
    const ctx = t.app.ctx();
    expect((await run(ctx, { purpose: 'demo.summary', input: { week: 1 } })).output).toEqual({
      sentence: '{name} practiced 3 times.',
      minutes: 45,
    });
    await expect(run(ctx, { purpose: 'demo.summary', input: { week: 2 } })).rejects.toThrow(
      /check_failed/,
    );
  });

  it('refuses providers not cleared for the class, and inputs with contact details or names', async () => {
    const ctx = t.app.ctx();
    await expect(run(ctx, { purpose: 'demo.child', input: { step: 1 } })).rejects.toThrow(
      /not cleared for the "child-facing" class/,
    );
    await expect(
      run(ctx, { purpose: 'demo.greet', input: { note: 'mail jane@example.com' } }),
    ).rejects.toThrow(AiInputRejected);
    await expect(
      run(ctx, { purpose: 'demo.greet', input: { note: 'Maya did well' }, forbidden: ['Maya'] }),
    ).rejects.toThrow(AiInputRejected);
    await expect(run(ctx, { purpose: 'nope.nope', input: {} })).rejects.toThrow(/Undeclared/);
  });

  it('sends calls to the fallback once the daily cap is reached', async () => {
    const ctx = t.app.ctx();
    expect((await run(ctx, { purpose: 'demo.capped', input: {} })).status).toBe('ok');
    expect(await run(ctx, { purpose: 'demo.capped', input: {} })).toMatchObject({
      status: 'capped',
      output: 'capped',
    });
  });

  it('lists calls in the AI log for the Owner', async () => {
    const owner = { kind: 'operator' as const, id: 'o1', roles: ['owner'] };
    const ctx = t.app.ctx({ actor: owner });
    const calls = await ctx.em.find(AiCall, {}, { orderBy: { id: 'desc' } });
    expect(calls.length).toBeGreaterThan(5);
    expect(new Set(calls.map((c) => c.status))).toEqual(
      new Set(['ok', 'error', 'check_failed', 'refused', 'capped']),
    );
  });
});

describe('ai on Google Vertex AI', () => {
  let t: TestApp;
  const vertexAi = aiModule({
    classes: { authoring: { providers: ['google-vertex'] }, 'child-facing': { providers: [] } },
    profiles: {
      'demo.greet': {
        runtime: 'direct',
        candidates: [{ provider: 'google-vertex', model: 'gemini-test' }],
        instructions: 'v1',
        limits: { maxOutputTokens: 100, timeoutMs: 4000, reasoning: 'minimal' },
      },
    },
    prices: { 'gemini-test': { input: 2, output: 10 } },
  });

  beforeAll(async () => {
    // Live mode against a fake Vertex endpoint: no network, no real key.
    t = await createTestApp({
      modules: [vertexAi, demo],
      env: { APE_AI_MODE: 'live', APE_ALLOW_LIVE_AI: '1', GOOGLE_VERTEX_API_KEY: 'test-key' },
    });
  });
  afterAll(async () => t?.close());
  afterEach(() => vi.unstubAllGlobals());

  it('calls Vertex with the pinned model and logs the cost', async () => {
    const urls: string[] = [];
    const bodies: { generationConfig?: { thinkingConfig?: unknown } }[] = [];
    // Every call runs through the one tool loop, which streams.
    const answer = {
      candidates: [
        { content: { role: 'model', parts: [{ text: 'Hello there.' }] }, finishReason: 'STOP' },
      ],
      usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 3, totalTokenCount: 15 },
    };
    vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
      urls.push(String(url));
      bodies.push(JSON.parse(String(init?.body ?? '{}')));
      return new Response(`data: ${JSON.stringify(answer)}\n\n`, {
        headers: { 'content-type': 'text/event-stream' },
      });
    });
    const result = await run<string>(t.app.ctx(), { purpose: 'demo.greet', input: { name: 'x' } });
    expect(result).toMatchObject({ output: 'Hello there.', status: 'ok', fallbackUsed: false });
    expect(urls[0]).toMatch(/aiplatform\.googleapis\.com.*gemini-test:streamGenerateContent/);
    expect(bodies[0]?.generationConfig?.thinkingConfig).toMatchObject({ thinkingLevel: 'minimal' });
    const call = await t.app.orm.em.fork().findOneOrFail(AiCall, { id: result.callId });
    expect(call).toMatchObject({ provider: 'google-vertex', model: 'gemini-test', tokensIn: 12 });
    expect(Number(call.costMicroUsd)).toBe(12 * 2 + 3 * 10);
  });

  it('allows a development-only provider outside production, never in production', () => {
    const config = {
      classes: { 'child-facing': { providers: [], developmentProviders: ['google-vertex'] } },
      profiles: {},
    } as const;
    const purpose = {
      key: 'demo.child',
      class: 'child-facing',
      kind: 'call',
      instructions: { v1: 'Coach.' },
    } as const;
    const profile = {
      runtime: 'direct',
      candidates: [{ provider: 'google-vertex', model: 'gemini-test' }],
      instructions: 'v1',
      limits: { maxOutputTokens: 100, timeoutMs: 4000 },
    } as const;
    expect(profileProblems(t.app, config, purpose, profile)).toEqual([]);
    const production = { ...t.app, env: { ...t.app.env, APE_ENV: 'production' as const } };
    expect(profileProblems(production, config, purpose, profile)).toEqual([
      'google-vertex is allowed for the "child-facing" class only outside production and staging',
    ]);
  });

  it("runs a call on direct only, an agent on direct or claude-agent, and claude-agent on Anthropic's models only", () => {
    const app = { ...t.app, env: { ...t.app.env, APE_AI_MODE: 'fixture' as const } };
    const config = {
      classes: { authoring: { providers: ['anthropic', 'openai'] } },
      profiles: {},
    } as const;
    const purpose = (kind: 'call' | 'agent') =>
      ({ key: 'demo.x', class: 'authoring', kind, instructions: { v1: 'x' } }) as const;
    const profile = (runtime: Runtime, provider: Provider = 'anthropic') =>
      ({
        runtime,
        candidates: [{ provider, model: MODEL }],
        instructions: 'v1',
        limits: { maxOutputTokens: 100, timeoutMs: 4000 },
      }) as const;
    expect(profileProblems(app, config, purpose('call'), profile('direct'))).toEqual([]);
    expect(profileProblems(app, config, purpose('agent'), profile('direct'))).toEqual([]);
    expect(profileProblems(app, config, purpose('call'), profile('claude-agent'))).toEqual([
      "a call can't run on the claude-agent runtime",
    ]);
    expect(profileProblems(app, config, purpose('agent'), profile('claude-agent'))).toEqual([]);
    expect(
      profileProblems(app, config, purpose('agent'), profile('claude-agent', 'openai')),
    ).toEqual(['the claude-agent runtime runs only anthropic models']);
    expect(profileProblems(app, config, purpose('agent'), profile('direct', 'openai'))).toEqual([]);
  });
});
