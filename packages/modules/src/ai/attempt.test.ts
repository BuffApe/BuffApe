import { type Ctx, defineModule, type PurposeDef } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { agent } from './agent.ts';
import { AiUnavailable } from './call.ts';
import { REST_MS } from './choose.ts';
import type { AiConfig, Candidate, Fixture, ProfileSpec } from './config.ts';
import { AiCall } from './entities.ts';
import { aiModule, run, stream } from './manifest.ts';

// The hand-over between a profile's candidates, the same for run, stream and agent: a failure
// before any output hands over to the next with one row each; a rate limit rests the candidate.

const LATER = 'Back soon.';

const purpose = (key: string, more: Partial<PurposeDef> = {}): PurposeDef => ({
  key,
  class: 'authoring',
  kind: 'call',
  instructions: { v1: 'Write a title.' },
  ...more,
});

const demo = defineModule({
  key: 'demo',
  description: 'A product module whose candidates fail in turn.',
  purposes: [
    purpose('demo.title'),
    purpose('demo.limited', { fallback: () => LATER }),
    purpose('demo.down'),
    purpose('demo.down_alone', { fallback: () => LATER }),
    purpose('demo.tutor'),
    purpose('demo.typed', { output: z.object({ title: z.string() }) }),
    purpose('demo.review', { kind: 'agent', output: z.object({ passed: z.boolean() }) }),
  ],
});

const claude = (model: string): Candidate => ({ provider: 'anthropic', model });

const profile = (
  candidates: ProfileSpec['candidates'],
  limits: Partial<ProfileSpec['limits']> = {},
): ProfileSpec => ({
  runtime: 'direct',
  candidates,
  instructions: 'v1',
  limits: { maxOutputTokens: 100, timeoutMs: 4000, ...limits },
});

const fails = (model: string, how: Fixture['fails']): Fixture => ({
  model,
  fails: how,
  output: '',
});

const config: AiConfig = {
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: {
    'demo.title': profile([claude('model-a'), claude('model-b'), claude('model-c')]),
    'demo.limited': profile([claude('model-d')]),
    // The candidates share the first-token limit: long enough for the second to answer under load.
    'demo.tutor': profile([claude('model-slow'), claude('model-c')], { firstTokenMs: 300 }),
    'demo.typed': profile([claude('model-a'), claude('model-c')]),
    'demo.review': profile([claude('model-a'), claude('model-c')]),
  },
  fixtures: {
    'demo.title': [fails('model-a', 'error'), fails('model-b', 'rate_limited'), { output: 'C.' }],
    'demo.limited': [fails('model-d', 'rate_limited')],
    'demo.tutor': [fails('model-slow', 'timeout'), { output: 'Hello there.' }],
    // Model A writes something that isn't the typed output.
    'demo.typed': [{ model: 'model-a', output: 'Not JSON.' }, { output: { title: 'C' } }],
    'demo.review': [fails('model-a', 'error'), { output: { passed: true } }],
  },
};

describe('handing over between candidates', () => {
  let t: TestApp;
  /** The calls of one request: candidate, status, whether it handed over or fell back, and why. */
  const rows = async (ctx: Ctx) =>
    (
      await t.app.orm.em
        .fork()
        .find(AiCall, { requestId: ctx.requestId }, { orderBy: { id: 'asc' } })
    ).map((r) => [r.model, r.status, r.fallbackUsed, r.error]);

  beforeAll(async () => {
    t = await createTestApp({ modules: [aiModule(config), demo] });
  });
  afterAll(async () => t?.close());
  afterEach(() => vi.useRealTimers());

  it('hands a failure over to the next candidate, one row each; a rate-limited one rests 60 s', async () => {
    const first = t.app.ctx();
    const before = Date.now();
    expect(await run(first, { purpose: 'demo.title', input: {} })).toMatchObject({
      output: 'C.',
      status: 'ok',
      fallbackUsed: false,
    });
    const after = Date.now();
    expect(await rows(first)).toEqual([
      ['model-a', 'error', true, 'The model failed (fixture: error)'],
      ['model-b', 'error', true, 'Rate limited (fixture)'],
      ['model-c', 'ok', false, null],
    ]);
    // B rests: no call tries it for 60 s. A's failure wasn't a rate limit, so A is tried.
    const tried = async (at: number) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(at);
      const ctx = t.app.ctx();
      await run(ctx, { purpose: 'demo.title', input: {} });
      vi.useRealTimers();
      return (await rows(ctx)).map(([model]) => model).sort();
    };
    expect(await tried(before + REST_MS - 1)).toEqual(['model-a', 'model-c']);
    expect(await tried(after + REST_MS + 1)).toEqual(['model-a', 'model-b', 'model-c']);
  });

  it("with every candidate resting, the call fails without running any: the product's fallback answers", async () => {
    const ctx = t.app.ctx();
    const limited = await run(ctx, { purpose: 'demo.limited', input: {} });
    expect(limited).toMatchObject({ output: LATER, status: 'error', fallbackUsed: true });
    const resting = await run(ctx, { purpose: 'demo.limited', input: {} });
    expect(resting).toMatchObject({ output: LATER, status: 'error', fallbackUsed: true });
    expect(await rows(ctx)).toEqual([
      ['model-d', 'error', true, 'Rate limited (fixture)'],
      ['model-d', 'error', true, 'model-d is resting after a rate limit or a server error'],
    ]);
  });

  it('hands a streamed call over when no first token comes in time', async () => {
    const ctx = t.app.ctx();
    const pieces: string[] = [];
    const result = await stream(ctx, {
      purpose: 'demo.tutor',
      input: {},
      onText: (text) => pieces.push(text),
    });
    expect(result).toMatchObject({ status: 'ok', fallbackUsed: false, text: 'Hello there.' });
    expect(pieces.join('')).toBe('Hello there.');
    expect(await rows(ctx)).toEqual([
      ['model-slow', 'timeout', true, 'no first token within 300 ms'],
      ['model-c', 'ok', false, null],
    ]);
  });

  it('hands an agent over in its job the same way', async () => {
    const ctx: Ctx = { ...t.app.ctx(), job: { name: 'demo.review_set', key: 'job-1' } };
    const review = await agent(ctx, { purpose: 'demo.review', input: {} });
    expect(review).toMatchObject({ output: { passed: true }, status: 'ok' });
    expect(await rows(ctx)).toEqual([
      ['model-a', 'error', true, 'The model failed (fixture: error)'],
      ['model-c', 'ok', false, null],
    ]);
  });

  it('never hands over after output: the next candidate would repeat what went out', async () => {
    const ctx = t.app.ctx();
    await expect(run(ctx, { purpose: 'demo.typed', input: {} })).rejects.toThrow(
      new AiUnavailable('demo.typed: check_failed (output does not match the schema)'),
    );
    expect(await rows(ctx)).toEqual([
      ['model-a', 'check_failed', false, 'output does not match the schema'],
    ]);
  });
});

describe('handing over on a provider', () => {
  let t: TestApp;
  const vertex = (model: string) => ({ provider: 'google-vertex', model }) as const;
  const live = aiModule({
    classes: { authoring: { providers: ['google-vertex'] } },
    profiles: {
      'demo.title': profile([vertex('gemini-busy'), vertex('gemini-ok')]),
      'demo.typed': profile([vertex('gemini-bad'), vertex('gemini-ok')]),
      'demo.tutor': profile([vertex('gemini-drop'), vertex('gemini-ok')]),
      'demo.down': profile([vertex('gemini-down'), vertex('gemini-ok')]),
      'demo.down_alone': profile([vertex('gemini-down-alone')]),
    },
  });
  const bytes = (chunk: object) => new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`);
  const part = (text: string) => ({ content: { role: 'model', parts: [{ text }] } });
  const sse = (body: ReadableStream<Uint8Array>) =>
    new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  const failure = (status: number, message: string) =>
    new Response(JSON.stringify({ error: { code: status, message } }), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  const answer = () =>
    sse(
      new ReadableStream({
        start(c) {
          c.enqueue(bytes({ candidates: [{ ...part('{"title":"Hi"}'), finishReason: 'STOP' }] }));
          c.close();
        },
      }),
    );
  /**
   * One piece of text, then the connection drops on a later turn of the event loop, as a network
   * does. Erroring a stream discards what it still holds, so a drop on the same turn can reach
   * the reader before the text (Node 24.16 and newer).
   */
  const dropped = () => {
    let pulls = 0;
    return sse(
      new ReadableStream({
        async pull(c) {
          if (pulls++ === 0) return c.enqueue(bytes({ candidates: [part('Hello ')] }));
          await new Promise((resolve) => setTimeout(resolve, 20));
          c.error(new Error('connection reset'));
        },
      }),
    );
  };
  const models: string[] = [];

  beforeAll(async () => {
    // Live mode against a fake Vertex endpoint: no network, no real key.
    t = await createTestApp({
      modules: [live, demo],
      env: { APE_AI_MODE: 'live', APE_ALLOW_LIVE_AI: '1', GOOGLE_VERTEX_API_KEY: 'test-key' },
    });
    vi.stubGlobal('fetch', async (url: string | URL) => {
      const model = /models\/([\w.-]+):/.exec(String(url))?.[1] ?? '';
      models.push(model);
      if (model === 'gemini-busy') return failure(429, 'Resource exhausted.');
      if (model === 'gemini-bad') return failure(400, 'Invalid argument.');
      if (model.startsWith('gemini-down')) return failure(503, 'Service unavailable.');
      if (model === 'gemini-drop') return dropped();
      return answer();
    });
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await t?.close();
  });

  it('rests a candidate the provider rate-limits, and not one whose request it refused', async () => {
    models.length = 0;
    for (let i = 0; i < 2; i++) {
      await run(t.app.ctx(), { purpose: 'demo.title', input: {} });
      await run(t.app.ctx(), { purpose: 'demo.typed', input: {} });
    }
    expect(models).toEqual([
      ...['gemini-busy', 'gemini-ok', 'gemini-bad', 'gemini-ok'],
      ...['gemini-ok', 'gemini-bad', 'gemini-ok'],
    ]);
  });

  it('rests a candidate after a server error only while another can still run', async () => {
    models.length = 0;
    for (let i = 0; i < 2; i++) {
      await run(t.app.ctx(), { purpose: 'demo.down', input: {} });
      const alone = await run(t.app.ctx(), { purpose: 'demo.down_alone', input: {} });
      expect(alone).toMatchObject({ status: 'error', output: LATER });
    }
    // The only candidate is tried again on the next call: one passing error doesn't stop AI.
    expect(models).toEqual([
      ...['gemini-down', 'gemini-ok', 'gemini-down-alone'],
      ...['gemini-ok', 'gemini-down-alone'],
    ]);
  });

  it('ends a call that failed after its first output, without the next candidate', async () => {
    models.length = 0;
    const ctx = t.app.ctx();
    await expect(run(ctx, { purpose: 'demo.tutor', input: {} })).rejects.toThrow(AiUnavailable);
    expect(models).toEqual(['gemini-drop']);
    const [row] = await t.app.orm.em.fork().find(AiCall, { requestId: ctx.requestId });
    expect(row).toMatchObject({ model: 'gemini-drop', status: 'error', output: 'Hello ' });
  });
});
