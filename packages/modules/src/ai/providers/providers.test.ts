import { defineModule } from '@buffcore/server';
import { createTestApp, type TestApp, testEnv } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AiUnavailable } from '../call.ts';
import type { ProfileSpec } from '../config.ts';
import { AiCall } from '../entities.ts';
import { aiModule, run, stream } from '../manifest.ts';
import { modelFor, PROVIDERS, type Provider } from './index.ts';

// Live mode against fake provider endpoints: no network, no real key.

const greet = (key: string) =>
  ({ key, class: 'authoring', kind: 'call', instructions: { v1: 'Greet the reader.' } }) as const;

const demo = defineModule({
  key: 'demo',
  description: 'A product module with one purpose per provider.',
  purposes: [greet('demo.anthropic'), greet('demo.openai'), greet('demo.vertex')],
});

const spec = (provider: Provider, model: string): ProfileSpec => ({
  runtime: 'direct',
  candidates: [{ provider, model }],
  instructions: 'v1',
  limits: { maxOutputTokens: 100, timeoutMs: 4000 },
});

const ai = aiModule({
  classes: { authoring: { providers: ['anthropic', 'google-vertex', 'openai'] } },
  profiles: {
    'demo.anthropic': spec('anthropic', 'claude-test'),
    'demo.openai': spec('openai', 'gpt-test'),
    'demo.vertex': spec('google-vertex', 'gemini-test'),
  },
  // Anthropic's served model has its own price; OpenAI's served model costs what its pinned one does.
  prices: {
    'claude-test-20260101': { input: 3, output: 15 },
    'gpt-test': { input: 1, output: 4 },
    'gemini-test': { input: 2, output: 10 },
  },
});

const KEYS = {
  ANTHROPIC_API_KEY: 'test-anthropic-key',
  OPENAI_API_KEY: 'test-openai-key',
  GOOGLE_VERTEX_API_KEY: 'test-vertex-key',
};

const LIVE = { APE_AI_MODE: 'live', APE_ALLOW_LIVE_AI: '1' };

const sse = (chunks: object[]) =>
  new Response(
    chunks
      .map(
        (c) => `data: ${JSON.stringify(c)}

`,
      )
      .join(''),
    {
      headers: { 'content-type': 'text/event-stream' },
    },
  );

// Every call streams from its provider (the one tool loop), `run` too.

const anthropicStream = () =>
  sse([
    {
      type: 'message_start',
      message: {
        id: 'msg_1',
        model: 'claude-test-20260101',
        content: [],
        usage: { input_tokens: 20 },
      },
    },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hello ' } },
    {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: 'from Anthropic.' },
    },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
    { type: 'message_stop' },
  ]);

const openaiStream = () =>
  sse([
    {
      type: 'response.created',
      response: { id: 'resp_1', created_at: 1_767_225_600, model: 'gpt-test-2026-01-01' },
    },
    { type: 'response.output_item.added', output_index: 0, item: { type: 'message', id: 'msg_1' } },
    { type: 'response.output_text.delta', item_id: 'msg_1', delta: 'Hello from OpenAI.' },
    { type: 'response.output_item.done', output_index: 0, item: { type: 'message', id: 'msg_1' } },
    { type: 'response.completed', response: { usage: { input_tokens: 12, output_tokens: 3 } } },
  ]);

const vertexStream = () =>
  sse([
    {
      candidates: [
        {
          content: { role: 'model', parts: [{ text: 'Hello from Vertex.' }] },
          finishReason: 'STOP',
        },
      ],
      usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 4, totalTokenCount: 12 },
    },
  ]);

interface Sent {
  url: string;
  headers: Headers;
  body: Record<string, unknown>;
  /** Called through `providerFetch`, without Node's own time limits. */
  unlimited: boolean;
}

/** Answers each provider's endpoint as that provider would, and keeps what was sent. */
function fakeProviders(sent: Sent[]) {
  return async (url: string | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    const unlimited = Boolean((init as { dispatcher?: unknown } | undefined)?.dispatcher);
    sent.push({ url: String(url), headers: new Headers(init?.headers), body, unlimited });
    const host = new URL(String(url)).host;
    if (host === 'api.anthropic.com') return anthropicStream();
    if (host === 'api.openai.com') return openaiStream();
    if (host.endsWith('aiplatform.googleapis.com')) return vertexStream();
    throw new Error(`unexpected call to ${host}`);
  };
}

describe('providers, called directly', () => {
  let t: TestApp;
  const sent: Sent[] = [];
  const row = (id: string) => t.app.orm.em.fork().findOneOrFail(AiCall, { id });

  beforeAll(async () => {
    t = await createTestApp({ modules: [ai, demo], env: { ...LIVE, ...KEYS } });
  });
  afterAll(async () => t?.close());
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    sent.length = 0;
  });

  it('picks each provider by its key, with its own credentials from the env', async () => {
    vi.stubGlobal('fetch', fakeProviders(sent));
    // The machine's env never sends a call elsewhere.
    vi.stubEnv('ANTHROPIC_BASE_URL', 'https://elsewhere.example/v1');
    vi.stubEnv('OPENAI_BASE_URL', 'https://elsewhere.example/v1');
    const ctx = t.app.ctx();
    const answers = [
      await run<string>(ctx, { purpose: 'demo.anthropic', input: {} }),
      await run<string>(ctx, { purpose: 'demo.openai', input: {} }),
      await run<string>(ctx, { purpose: 'demo.vertex', input: {} }),
    ];
    expect(answers.map((a) => [a.status, a.output])).toEqual([
      ['ok', 'Hello from Anthropic.'],
      ['ok', 'Hello from OpenAI.'],
      ['ok', 'Hello from Vertex.'],
    ]);
    const [anthropic, openai, vertex] = sent;
    expect(anthropic?.url).toBe('https://api.anthropic.com/v1/messages');
    expect(anthropic?.headers.get('x-api-key')).toBe(KEYS.ANTHROPIC_API_KEY);
    expect(anthropic?.body.model).toBe('claude-test');
    expect(openai?.url).toBe('https://api.openai.com/v1/responses');
    expect(openai?.headers.get('authorization')).toBe(`Bearer ${KEYS.OPENAI_API_KEY}`);
    expect(openai?.body).toMatchObject({ model: 'gpt-test', store: false });
    expect(vertex?.url).toMatch(/aiplatform\.googleapis\.com.*gemini-test:streamGenerateContent/);
    // Each calls through providerFetch: the profile's timeoutMs governs, not Node's 300 s.
    expect(sent.map((s) => s.unlimited)).toEqual([true, true, true]);
  });

  it('logs the model that served each call and its cost on the row', async () => {
    vi.stubGlobal('fetch', fakeProviders(sent));
    const ctx = t.app.ctx();
    const rows = [];
    for (const purpose of ['demo.anthropic', 'demo.openai', 'demo.vertex']) {
      rows.push(await row((await run(ctx, { purpose, input: {} })).callId));
    }
    expect(rows.map((r) => [r.provider, r.model, r.tokensIn, r.tokensOut])).toEqual([
      ['anthropic', 'claude-test-20260101', 20, 5],
      ['openai', 'gpt-test-2026-01-01', 12, 3],
      ['google-vertex', 'gemini-test', 8, 4],
    ]);
    expect(rows.map((r) => Number(r.costMicroUsd))).toEqual([
      20 * 3 + 5 * 15, // the served model's price
      12 * 1 + 3 * 4, // no price for the served model: the pinned model's
      8 * 2 + 4 * 10,
    ]);
  });

  it('streams on the provider by its key, and logs the model that served', async () => {
    vi.stubGlobal('fetch', fakeProviders(sent));
    const result = await stream(t.app.ctx(), { purpose: 'demo.anthropic', input: {} });
    expect(result).toMatchObject({ status: 'ok', text: 'Hello from Anthropic.' });
    expect(sent[0]?.body).toMatchObject({ model: 'claude-test', stream: true });
    const call = await row(result.callId);
    expect(call).toMatchObject({ provider: 'anthropic', model: 'claude-test-20260101' });
    expect(Number(call.costMicroUsd)).toBe(20 * 3 + 5 * 15);
  });
});

describe('a provider without credentials', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [ai, demo], env: LIVE });
  });
  afterAll(async () => t?.close());
  afterEach(() => vi.unstubAllGlobals());

  it('is refused, naming the env variables to set, and is never called', async () => {
    const sent: Sent[] = [];
    vi.stubGlobal('fetch', fakeProviders(sent));
    const ctx = t.app.ctx();
    await expect(run(ctx, { purpose: 'demo.openai', input: {} })).rejects.toThrow(
      'demo.openai: refused (no credentials for openai: set OPENAI_API_KEY)',
    );
    await expect(stream(ctx, { purpose: 'demo.anthropic', input: {} })).rejects.toThrow(
      'no credentials for anthropic: set ANTHROPIC_API_KEY',
    );
    await expect(run(ctx, { purpose: 'demo.vertex', input: {} })).rejects.toThrow(
      'no credentials for google-vertex: set GOOGLE_VERTEX_API_KEY, or GOOGLE_VERTEX_PROJECT',
    );
    expect(sent).toEqual([]);
    const rows = await t.app.orm.em
      .fork()
      .find(AiCall, { requestId: ctx.requestId }, { orderBy: { id: 'asc' } });
    expect(rows.map((r) => [r.provider, r.status])).toEqual([
      ['openai', 'refused'],
      ['anthropic', 'refused'],
      ['google-vertex', 'refused'],
    ]);
    expect(rows[0]?.error).toContain('set OPENAI_API_KEY');
  });
});

describe('modelFor', () => {
  const env = testEnv(KEYS);
  const made = (provider: string) =>
    modelFor(env, { provider, model: 'pinned-1' }) as { provider: string; modelId: string };

  it('makes the model of the provider a profile names', () => {
    expect(PROVIDERS).toEqual(['anthropic', 'google-vertex', 'openai']);
    expect(made('anthropic')).toMatchObject({
      provider: 'anthropic.messages',
      modelId: 'pinned-1',
    });
    expect(made('openai')).toMatchObject({ provider: 'openai.responses', modelId: 'pinned-1' });
    expect(made('google-vertex').provider).toMatch(/^google\.vertex/);
  });

  it('refuses a provider not built, or one without credentials', () => {
    expect(() => made('azure-openai')).toThrow(AiUnavailable);
    expect(() => made('azure-openai')).toThrow('the azure-openai provider is not built yet');
    const bare = testEnv();
    expect(() => modelFor(bare, { provider: 'openai', model: 'gpt-test' })).toThrow(
      'no credentials for openai: set OPENAI_API_KEY',
    );
    const project = testEnv({ GOOGLE_VERTEX_PROJECT: 'demo-project' });
    expect(modelFor(project, { provider: 'google-vertex', model: 'gemini-test' })).toBeTruthy();
  });
});
