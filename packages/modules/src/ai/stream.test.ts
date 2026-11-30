import { defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import ops from '../ops/manifest.ts';
import { setSwitch } from '../ops/switches.ts';
import { AiInputRejected, AiUnavailable } from './call.ts';
import type { ProfileSpec } from './config.ts';
import { AiCall } from './entities.ts';
import { aiModule, stream } from './manifest.ts';
import { defineTool } from './tools.ts';

const MODEL = 'claude-haiku-5-5';
const BACKUP = 'claude-backup-1';
const HINT = 'Let us look at the hint together.';

const tutor = (key: string, more: object = {}) => ({
  key,
  class: 'authoring',
  kind: 'call' as const,
  instructions: { v1: 'Coach; never give the answer.' },
  ...more,
});

const demo = defineModule({
  key: 'demo',
  description: 'A product module with streamed AI purposes.',
  purposes: [
    tutor('demo.tutor', { fallback: () => HINT }),
    tutor('demo.short', { fallback: () => HINT }),
    tutor('demo.quiet'),
    tutor('demo.checked', {
      check: (text: unknown) => (String(text).includes('42') ? 'reveals the answer' : undefined),
    }),
    tutor('demo.summary', { output: z.object({ sentence: z.string() }) }),
  ],
});

const profile = (
  limits: Partial<ProfileSpec['limits']> = {},
  candidates: ProfileSpec['candidates'] = [{ provider: 'anthropic', model: MODEL }],
): ProfileSpec => ({
  runtime: 'direct',
  candidates,
  instructions: 'v1',
  limits: { maxOutputTokens: 200, timeoutMs: 4000, ...limits },
});

const ai = aiModule({
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: {
    'demo.tutor': profile({ maxSteps: 3 }, [
      { provider: 'anthropic', model: MODEL },
      { provider: 'anthropic', model: BACKUP },
    ]),
    'demo.short': profile({ maxSteps: 1 }),
    'demo.quiet': profile(),
    'demo.checked': profile(),
    'demo.summary': profile(),
  },
  prices: { [MODEL]: { input: 1, output: 5 } },
  fixtures: {
    'demo.tutor': [
      {
        when: { step: 1 },
        toolCalls: [{ tool: 'give_hint', input: { rung: 1 } }],
        output: 'Try counting by tens, {name}.',
        usage: { inputTokens: 120, outputTokens: 9 },
      },
      { when: { step: 2 }, toolCalls: [{ tool: 'leak', input: {} }], output: 'Okay.' },
    ],
    'demo.short': [
      { toolCalls: [{ tool: 'give_hint', input: { rung: 1 } }], output: 'Count by tens.' },
    ],
    'demo.checked': [{ output: 'The answer is 42.' }],
  },
});

describe('ai.stream', () => {
  let t: TestApp;
  const rungs: number[] = [];
  const tools = {
    give_hint: defineTool({
      description: 'Shows the next hint on screen.',
      input: z.object({ rung: z.number() }),
      run: ({ rung }) => {
        rungs.push(rung);
        return { shown: `hint ${rung}` };
      },
    }),
    leak: defineTool({
      description: 'A tool that returns contact details by mistake.',
      input: z.object({}),
      run: () => ({ note: 'write to jane@example.com' }),
    }),
  };
  const row = (id: string) => t.app.orm.em.fork().findOneOrFail(AiCall, { id });

  beforeAll(async () => {
    t = await createTestApp({ modules: [ops, ai, demo] });
  });
  afterAll(async () => t?.close());

  it('streams a fixture tool loop: the tool runs for real, the row shows the steps and the cost', async () => {
    rungs.length = 0;
    const pieces: string[] = [];
    const result = await stream(t.app.ctx(), {
      purpose: 'demo.tutor',
      input: { step: 1 },
      tools,
      onText: (text) => pieces.push(text),
    });
    expect(result).toMatchObject({ status: 'ok', fallbackUsed: false });
    expect(result.text).toBe('Try counting by tens, {name}.');
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.join('')).toBe(result.text);
    expect(rungs).toEqual([1]);
    const call = await row(result.callId);
    expect(call).toMatchObject({ status: 'ok', model: MODEL, tokensIn: 120, tokensOut: 9 });
    expect(call.output).toBe(result.text);
    expect(call.steps).toEqual([
      {
        text: '',
        toolCalls: [{ tool: 'give_hint', input: { rung: 1 }, output: { shown: 'hint 1' } }],
      },
      { text: 'Try counting by tens, {name}.', toolCalls: [] },
    ]);
    expect(Number(call.costMicroUsd)).toBe(120 * 1 + 9 * 5);
  });

  it('stops at the step cap: the last step may only write', async () => {
    rungs.length = 0;
    const result = await stream(t.app.ctx(), { purpose: 'demo.short', input: {}, tools });
    expect(result).toMatchObject({ status: 'ok', text: 'Count by tens.' });
    expect(rungs).toEqual([]);
    expect((await row(result.callId)).steps).toHaveLength(1);
  });

  it('aborts when the caller stops it, and logs the text it had produced', async () => {
    const stop = new AbortController();
    const pieces: string[] = [];
    const result = await stream(t.app.ctx(), {
      purpose: 'demo.tutor',
      input: { step: 1 },
      tools,
      signal: stop.signal,
      onText: (text) => {
        pieces.push(text);
        stop.abort();
      },
    });
    expect(result).toMatchObject({ status: 'aborted', fallbackUsed: false, text: 'Try ' });
    expect(pieces).toEqual(['Try ']);
    const call = await row(result.callId);
    expect(call).toMatchObject({ status: 'aborted', output: 'Try ', fallbackUsed: false });
    expect(call.steps?.[0]?.toolCalls[0]?.tool).toBe('give_hint');
  });

  it("falls back before the first token: the next candidate, then the product's", async () => {
    const pieces: string[] = [];
    const ctx = t.app.ctx();
    const result = await stream(ctx, {
      purpose: 'demo.tutor',
      input: { step: 9 },
      onText: (text) => pieces.push(text),
    });
    expect(result).toMatchObject({ status: 'error', fallbackUsed: true, text: HINT });
    expect(pieces).toEqual([HINT]);
    const rows = await t.app.orm.em
      .fork()
      .find(AiCall, { requestId: ctx.requestId }, { orderBy: { id: 'asc' } });
    expect(rows.map((r) => [r.model, r.status, r.fallbackUsed, r.error])).toEqual([
      [MODEL, 'error', true, 'no fixture for demo.tutor'],
      [BACKUP, 'error', true, 'no fixture for demo.tutor'],
    ]);
    await expect(stream(ctx, { purpose: 'demo.quiet', input: {} })).rejects.toThrow(AiUnavailable);
  });

  it('answers killed with the fallback while the purpose is switched off', async () => {
    const owner = t.app.ctx({ actor: { kind: 'operator', id: 'o1', roles: ['owner'] } });
    await setSwitch(owner, 'demo.tutor', true);
    const result = await stream(t.app.ctx(), { purpose: 'demo.tutor', input: { step: 1 }, tools });
    expect(result).toMatchObject({ status: 'killed', fallbackUsed: true, text: HINT });
    expect(await row(result.callId)).toMatchObject({ status: 'killed', steps: null });
    await setSwitch(owner, 'demo.tutor', false);
    await expect(stream(t.app.ctx(), { purpose: 'demo.quiet', input: {} })).rejects.toThrow(
      AiUnavailable,
    );
  });

  it('checks the input and every tool result: contact details and names never reach a model', async () => {
    const ctx = t.app.ctx();
    await expect(
      stream(ctx, { purpose: 'demo.tutor', input: { note: 'mail jane@example.com' } }),
    ).rejects.toThrow(AiInputRejected);
    await expect(
      stream(ctx, { purpose: 'demo.tutor', input: { note: 'Maya tried' }, forbidden: ['Maya'] }),
    ).rejects.toThrow(AiInputRejected);
    const result = await stream(ctx, { purpose: 'demo.tutor', input: { step: 2 }, tools });
    expect(result).toMatchObject({ status: 'ok', text: 'Okay.' });
    const call = await row(result.callId);
    expect(call.steps?.[0]?.toolCalls[0]).toMatchObject({
      tool: 'leak',
      error: 'Input contains contact details',
    });
    expect(JSON.stringify(call.steps)).not.toContain('jane@example.com');
  });

  it('runs the code check on the whole text and records a failure', async () => {
    const result = await stream(t.app.ctx(), { purpose: 'demo.checked', input: {} });
    expect(result).toMatchObject({ status: 'check_failed', text: 'The answer is 42.' });
    expect(await row(result.callId)).toMatchObject({
      status: 'check_failed',
      error: 'reveals the answer',
    });
    await expect(stream(t.app.ctx(), { purpose: 'demo.summary', input: {} })).rejects.toThrow(
      /structured output/,
    );
  });
});

describe('ai.stream on Google Vertex AI', () => {
  let t: TestApp;
  const vertex = (model: string) => ({ provider: 'google-vertex', model }) as const;
  const live = aiModule({
    classes: { authoring: { providers: ['google-vertex'] } },
    profiles: {
      // The candidates share the first-token limit: long enough for the second to answer under load.
      'demo.tutor': profile({ firstTokenMs: 300 }, [vertex('gemini-slow'), vertex('gemini-fast')]),
    },
    prices: { 'gemini-fast': { input: 2, output: 10 } },
  });
  const sse = (chunks: object[]) =>
    new Response(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join(''), {
      headers: { 'content-type': 'text/event-stream' },
    });
  const text = (value: string) => ({ content: { role: 'model', parts: [{ text: value }] } });

  beforeAll(async () => {
    // Live mode against a fake Vertex endpoint: no network, no real key.
    t = await createTestApp({
      modules: [live, demo],
      env: { APE_AI_MODE: 'live', APE_ALLOW_LIVE_AI: '1', GOOGLE_VERTEX_API_KEY: 'test-key' },
    });
  });
  afterAll(async () => t?.close());
  afterEach(() => vi.unstubAllGlobals());

  it('tries the second candidate when no first token arrives in time', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', (url: string | URL, init?: RequestInit) => {
      urls.push(String(url));
      if (String(url).includes('gemini-slow')) {
        // Never answers: only the first-token limit ends it.
        return new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
        );
      }
      return Promise.resolve(
        sse([
          { candidates: [text('Hello ')] },
          {
            candidates: [{ ...text('there.'), finishReason: 'STOP' }],
            usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 3, totalTokenCount: 15 },
          },
        ]),
      );
    });
    const ctx = t.app.ctx();
    const result = await stream(ctx, { purpose: 'demo.tutor', input: { step: 1 } });
    expect(result).toMatchObject({ status: 'ok', fallbackUsed: false, text: 'Hello there.' });
    expect(urls[0]).toMatch(/gemini-slow:streamGenerateContent/);
    expect(urls[1]).toMatch(/gemini-fast:streamGenerateContent/);
    const rows = await t.app.orm.em
      .fork()
      .find(AiCall, { requestId: ctx.requestId }, { orderBy: { id: 'asc' } });
    expect(rows.map((r) => [r.model, r.status, r.fallbackUsed, r.error])).toEqual([
      ['gemini-slow', 'timeout', true, 'no first token within 300 ms'],
      ['gemini-fast', 'ok', false, null],
    ]);
    expect(Number(rows[1]?.costMicroUsd)).toBe(12 * 2 + 3 * 10);
  });
});
