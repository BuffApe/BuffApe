import { defineModule, type PurposeDef } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { AiConfig, ProfileSpec } from './config.ts';
import { AiCall } from './entities.ts';
import { blank, recorded } from './loop.ts';
import { aiModule, run } from './manifest.ts';
import type { Provider } from './providers/index.ts';
import { RESEARCH } from './research.ts';
import { defineTool } from './tools.ts';

// The `research` tool: a research purpose gets its provider's own web search, and the pages its
// answer cites are kept on the row's steps. (A candidate whose model can't search is skipped:
// choose.test.ts.)

const say = (key: string, more: Partial<PurposeDef> = {}): PurposeDef => ({
  key,
  class: 'authoring',
  kind: 'call',
  instructions: { v1: 'Answer from what you find on the web, citing your pages.' },
  ...more,
});

const RESEARCHER = say('demo.research', { research: true });

const PURPOSES = [
  RESEARCHER,
  say('demo.anthropic', { research: true }),
  say('demo.openai', { research: true }),
  say('demo.vertex', { research: true }),
  say('demo.plain'),
];

const demo = defineModule({
  key: 'demo',
  description: 'A product module with research purposes, one per provider.',
  purposes: PURPOSES,
});

const profile = (provider: Provider, model: string): ProfileSpec => ({
  runtime: 'direct',
  candidates: [{ provider, model }],
  instructions: 'v1',
  limits: { maxOutputTokens: 200, timeoutMs: 4000 },
});

const CLOUDS = { url: 'https://example.org/clouds', title: 'How clouds form' };
const RAIN = { url: 'https://example.net/rain' };
const PAGES = [CLOUDS, RAIN];

const config: AiConfig = {
  classes: { authoring: { providers: ['anthropic', 'google-vertex', 'openai'] } },
  profiles: {
    'demo.research': profile('google-vertex', 'gemini-3.6-flash'),
    'demo.anthropic': profile('anthropic', 'claude-sonnet-5-5'),
    'demo.openai': profile('openai', 'gpt-6-luna'),
    'demo.vertex': profile('google-vertex', 'gemini-3.6-flash'),
    'demo.plain': profile('google-vertex', 'gemini-3.6-flash'),
  },
  fixtures: {
    'demo.research': [
      // A page cited twice is kept once.
      {
        when: { word: 'vapour' },
        toolCalls: [{ tool: 'lookup', input: { word: 'vapour' } }],
        output: 'Vapour is water in the air.',
        sources: [RAIN],
      },
      { output: 'Clouds form when water vapour cools.', sources: [...PAGES, CLOUDS] },
    ],
  },
};

const rowOf = (t: TestApp, id: string) => t.app.orm.em.fork().findOneOrFail(AiCall, { id });

describe('research, in fixture mode', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [aiModule(config), demo] });
  });
  afterAll(async () => t?.close());

  it('answers, with the cited pages on the row’s steps', async () => {
    const answer = await run<string>(t.app.ctx(), { purpose: 'demo.research', input: {} });
    expect(answer).toMatchObject({ status: 'ok', output: 'Clouds form when water vapour cools.' });
    const row = await rowOf(t, answer.callId);
    expect(row.steps).toEqual([
      { text: 'Clouds form when water vapour cools.', toolCalls: [], sources: PAGES },
    ]);
  });

  it('runs the product’s tools beside it', async () => {
    const lookup = defineTool({
      description: 'Look a word up.',
      input: z.object({ word: z.string() }),
      run: ({ word }) => ({ word, meaning: 'water in the air' }),
    });
    const input = { word: 'vapour' };
    const answer = await run<string>(t.app.ctx(), {
      purpose: 'demo.research',
      input,
      tools: { lookup },
    });
    expect(answer.output).toBe('Vapour is water in the air.');
    const row = await rowOf(t, answer.callId);
    expect(row.steps).toEqual([
      {
        text: '',
        toolCalls: [{ tool: 'lookup', input, output: { ...input, meaning: 'water in the air' } }],
      },
      { text: 'Vapour is water in the air.', toolCalls: [], sources: [RAIN] },
    ]);
  });

  it('records the pages, not the provider’s searches, so a replay never searches', () => {
    const attempt = {
      ...blank('ok'),
      text: 'Answer.',
      steps: [
        {
          text: '',
          toolCalls: [
            { tool: RESEARCH, input: { query: 'clouds' } },
            { tool: 'lookup', input: { word: 'vapour' } },
          ],
          sources: [CLOUDS],
        },
        { text: 'Answer.', toolCalls: [{ tool: RESEARCH, input: { query: 'rain' } }] },
      ],
    };
    expect(recorded(RESEARCHER, attempt)).toEqual({
      output: 'Answer.',
      toolCalls: [{ tool: 'lookup', input: { word: 'vapour' } }],
      sources: [CLOUDS],
      usage: { inputTokens: 0, outputTokens: 0 },
    });
  });
});

// Live mode against fake provider endpoints: no network, no real key.

const KEYS = {
  ANTHROPIC_API_KEY: 'test-anthropic-key',
  OPENAI_API_KEY: 'test-openai-key',
  GOOGLE_VERTEX_API_KEY: 'test-vertex-key',
};

const sse = (chunks: object[]) =>
  new Response(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });

const anthropicStream = () =>
  sse([
    {
      type: 'message_start',
      message: { id: 'msg_1', model: 'claude-sonnet-5-5', content: [], usage: { input_tokens: 9 } },
    },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Found it.' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } },
    { type: 'message_stop' },
  ]);

const openaiStream = () =>
  sse([
    { type: 'response.created', response: { id: 'r1', created_at: 1_767_225_600, model: 'gpt' } },
    { type: 'response.output_item.added', output_index: 0, item: { type: 'message', id: 'm1' } },
    { type: 'response.output_text.delta', item_id: 'm1', delta: 'Found it.' },
    { type: 'response.output_item.done', output_index: 0, item: { type: 'message', id: 'm1' } },
    { type: 'response.completed', response: { usage: { input_tokens: 9, output_tokens: 3 } } },
  ]);

/** Vertex AI's answer grounded in Google Search: the pages come as grounding chunks. */
const vertexStream = () =>
  sse([
    {
      candidates: [
        {
          content: { role: 'model', parts: [{ text: 'Clouds form when vapour cools.' }] },
          finishReason: 'STOP',
          groundingMetadata: {
            webSearchQueries: ['how do clouds form'],
            groundingChunks: [
              { web: { uri: CLOUDS.url, title: CLOUDS.title } },
              { web: { uri: RAIN.url } },
            ],
          },
        },
      ],
      usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 4, totalTokenCount: 12 },
    },
  ]);

describe('research, on each provider', () => {
  let t: TestApp;
  const sent: { host: string; body: Record<string, unknown> }[] = [];

  beforeAll(async () => {
    t = await createTestApp({
      modules: [aiModule(config), demo],
      env: { APE_AI_MODE: 'live', APE_ALLOW_LIVE_AI: '1', ...KEYS },
    });
  });
  afterAll(async () => t?.close());
  afterEach(() => {
    vi.unstubAllGlobals();
    sent.length = 0;
  });

  const fake = async (url: string | URL, init?: RequestInit) => {
    const host = new URL(String(url)).host;
    sent.push({ host, body: JSON.parse(String(init?.body ?? '{}')) });
    if (host === 'api.anthropic.com') return anthropicStream();
    if (host === 'api.openai.com') return openaiStream();
    if (host.endsWith('aiplatform.googleapis.com')) return vertexStream();
    throw new Error(`unexpected call to ${host}`);
  };

  it('sends each provider its own search tool', async () => {
    vi.stubGlobal('fetch', fake);
    const ctx = t.app.ctx();
    for (const purpose of ['demo.anthropic', 'demo.openai', 'demo.vertex']) {
      expect((await run(ctx, { purpose, input: {} })).status).toBe('ok');
    }
    const [anthropic, openai, vertex] = sent.map((s) => s.body.tools);
    expect(anthropic).toEqual([{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }]);
    expect(openai).toEqual([expect.objectContaining({ type: 'web_search' })]);
    expect(vertex).toEqual([{ googleSearch: {} }]);
  });

  it('keeps the pages Vertex AI’s search grounded the answer in', async () => {
    vi.stubGlobal('fetch', fake);
    const answer = await run<string>(t.app.ctx(), { purpose: 'demo.vertex', input: {} });
    expect(answer.output).toBe('Clouds form when vapour cools.');
    const row = await rowOf(t, answer.callId);
    expect(row.steps?.[0]?.sources).toEqual(PAGES);
  });

  it('gives a purpose without research no search, and logs no steps', async () => {
    vi.stubGlobal('fetch', fake);
    const answer = await run(t.app.ctx(), { purpose: 'demo.plain', input: {} });
    expect(sent[0]?.body.tools).toBeUndefined();
    expect((await rowOf(t, answer.callId)).steps).toBeNull();
  });
});

describe('research on the claude-agent runtime', () => {
  it('is refused: research runs on direct', async () => {
    const { settingProblems } = await import('./config.ts');
    const agent = say('demo.agent', { kind: 'agent', research: true });
    const spec = { ...profile('anthropic', 'claude-sonnet-5-5'), runtime: 'claude-agent' } as const;
    expect(settingProblems({ ...config, profiles: {} }, agent, spec)).toEqual([
      'research runs on the direct runtime, not claude-agent',
    ]);
  });
});
