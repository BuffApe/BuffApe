import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Ctx, defineModule, enqueue } from '@buffcore/server';
import { createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { agent } from './agent.ts';
import { AiUnavailable } from './call.ts';
import type { ProfileSpec } from './config.ts';
import { AiCall } from './entities.ts';
import { aiModule, run, stream } from './manifest.ts';
import type { RunResult } from './run.ts';
import { defineTool } from './tools.ts';

// Agent runs and calls with tools on the `direct` runtime: one tool loop (loop.ts) with a step
// cap, the last step writing, and typed output at the end. Fixture agents run the tools for real.

const MODEL = 'claude-haiku-5-5';
const Review = z.object({ passed: z.boolean(), reasons: z.array(z.string()) });
type Review = z.infer<typeof Review>;

const purpose = (key: string, kind: 'call' | 'agent', more: object = {}) => ({
  key,
  class: 'authoring',
  kind,
  instructions: { v1: 'Read the item, then say whether it passes.' },
  ...more,
});

const reads: string[] = [];
let onRead = () => {};
const tools = {
  read_item: defineTool({
    description: 'Reads one item of the set.',
    input: z.object({ key: z.string() }),
    run: ({ key }) => {
      reads.push(key);
      onRead();
      return { text: 'Count by tens.' };
    },
  }),
  count_words: defineTool({
    description: 'Counts the words of a text.',
    input: z.object({ text: z.string() }),
    run: ({ text }) => ({ words: text.split(/\s+/).length }),
  }),
};
const reviewed: RunResult<Review>[] = [];

const demo = defineModule({
  key: 'demo',
  description: 'A product module with agents and a call with tools.',
  // The product's own job starts its agent.
  jobs: [
    {
      name: 'demo.review_set',
      run: async (payload, ctx) => {
        const input = payload as { set: string };
        const refs = { run: `run-${input.set}` };
        reviewed.push(await agent<Review>(ctx, { purpose: 'demo.review', input, tools, refs }));
      },
    },
  ],
  purposes: [
    purpose('demo.review', 'agent', { output: Review }),
    purpose('demo.wander', 'agent', { output: Review }),
    purpose('demo.strict', 'agent', {
      output: Review,
      fallback: () => ({ passed: false, reasons: ['not reviewed'] }),
    }),
    purpose('demo.title', 'call'),
    purpose('demo.picky', 'call', {
      check: (text: unknown) => (String(text).includes('tens') ? 'mentions tens' : undefined),
    }),
  ],
});

const profile = (limits: Partial<ProfileSpec['limits']> = {}): ProfileSpec => ({
  runtime: 'direct',
  candidates: [{ provider: 'anthropic', model: MODEL }],
  instructions: 'v1',
  limits: { maxOutputTokens: 400, timeoutMs: 4000, ...limits },
});

const read = (key: string) => ({ tool: 'read_item', input: { key } });

const ai = aiModule({
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: {
    'demo.review': profile(),
    'demo.wander': profile({ maxSteps: 3 }),
    'demo.strict': profile(),
    'demo.title': profile(),
    'demo.picky': profile(),
  },
  prices: { [MODEL]: { input: 1, output: 5 } },
  fixtures: {
    'demo.review': [
      {
        toolSteps: [[read('tip-1')], [{ tool: 'count_words', input: { text: 'Count by tens.' } }]],
        output: { passed: true, reasons: [] },
        usage: { inputTokens: 300, outputTokens: 20 },
      },
    ],
    // It would read ten items, one a step, if nothing stopped it.
    'demo.wander': [
      {
        toolSteps: Array.from({ length: 10 }, (_, i) => [read(`tip-${i}`)]),
        output: { passed: false, reasons: ['too long'] },
      },
    ],
    'demo.strict': [
      { when: { reply: 'text' }, output: 'It looks fine to me.' },
      { output: { passed: 'yes' } },
    ],
    'demo.title': [{ toolCalls: [read('tip-1')], output: 'Counting by tens' }],
    'demo.picky': [{ output: 'Counting by tens' }],
  },
});

describe('ai.agent', () => {
  let t: TestApp;
  /** A context in a job on the worker, as the worker builds it. */
  const inJob = (): Ctx => ({ ...t.app.ctx(), job: { name: 'demo.review_set', key: 'job-1' } });
  const row = (id: string) => t.app.orm.em.fork().findOneOrFail(AiCall, { id });

  beforeAll(async () => {
    t = await createTestApp({ modules: [ai, demo] });
  });
  afterAll(async () => t?.close());

  it('runs in a job: calls the tools for real, returns typed output, and logs its steps and cost', async () => {
    reads.length = 0;
    await enqueue(t.app.ctx(), 'demo.review_set', { set: 's1' });
    await drainJobs(t.app);
    const [result] = reviewed;
    if (!result) throw new Error('The job did not run the agent');
    expect(result).toMatchObject({ status: 'ok', fallbackUsed: false });
    expect(result.output).toEqual({ passed: true, reasons: [] });
    expect(reads).toEqual(['tip-1']);
    const call = await row(result.callId);
    expect(call).toMatchObject({
      purpose: 'demo.review',
      runtime: 'direct',
      status: 'ok',
      tokensIn: 300,
      tokensOut: 20,
      refs: { run: 'run-s1' },
      output: { passed: true, reasons: [] },
    });
    expect(Number(call.costMicroUsd)).toBe(300 * 1 + 20 * 5);
    expect(call.steps).toEqual([
      {
        text: '',
        toolCalls: [
          { tool: 'read_item', input: { key: 'tip-1' }, output: { text: 'Count by tens.' } },
        ],
      },
      {
        text: '',
        toolCalls: [
          { tool: 'count_words', input: { text: 'Count by tens.' }, output: { words: 3 } },
        ],
      },
      { text: '{"passed":true,"reasons":[]}', toolCalls: [] },
    ]);
  });

  it('stops a looping agent at the step cap: the last step writes the typed output', async () => {
    reads.length = 0;
    const result = await agent<Review>(inJob(), { purpose: 'demo.wander', input: {}, tools });
    expect(result).toMatchObject({
      status: 'ok',
      output: { passed: false, reasons: ['too long'] },
    });
    expect(reads).toEqual(['tip-0', 'tip-1']);
    const steps = (await row(result.callId)).steps ?? [];
    expect(steps.map((s) => s.toolCalls.length)).toEqual([1, 1, 0]);
  });

  it("refuses output that isn't of its type: the purpose's fallback answers", async () => {
    const result = await agent<Review>(inJob(), { purpose: 'demo.strict', input: {}, tools });
    expect(result).toMatchObject({
      status: 'check_failed',
      fallbackUsed: true,
      output: { passed: false, reasons: ['not reviewed'] },
    });
    expect(await row(result.callId)).toMatchObject({
      status: 'check_failed',
      error: 'output does not match the schema',
    });
    const prose = await agent(inJob(), { purpose: 'demo.strict', input: { reply: 'text' } });
    expect(prose).toMatchObject({ status: 'check_failed', fallbackUsed: true });
  });

  it('stops when its signal aborts, and logs the steps it took', async () => {
    const stop = new AbortController();
    onRead = () => stop.abort();
    const ctx = inJob();
    await expect(
      agent(ctx, { purpose: 'demo.review', input: {}, tools, signal: stop.signal }),
    ).rejects.toThrow(AiUnavailable);
    onRead = () => {};
    const [call] = await t.app.orm.em.fork().find(AiCall, { requestId: ctx.requestId });
    expect(call).toMatchObject({ status: 'aborted' });
    expect(call?.steps?.[0]?.toolCalls[0]?.tool).toBe('read_item');
  });

  it('throws in a request: an agent runs only in a job', async () => {
    const ctx = t.app.ctx();
    await expect(agent(ctx, { purpose: 'demo.review', input: {}, tools })).rejects.toThrow(
      'The agent "demo.review" runs only in a job: enqueue a job that runs it',
    );
    expect(await t.app.orm.em.fork().count(AiCall, { requestId: ctx.requestId })).toBe(0);
  });

  it('is refused by run and stream, and runs only agent purposes itself', async () => {
    const ctx = inJob();
    const refused = '"demo.review" is an agent: run it with ai.agent() in a job';
    await expect(run(ctx, { purpose: 'demo.review', input: {} })).rejects.toThrow(refused);
    await expect(stream(ctx, { purpose: 'demo.review', input: {} })).rejects.toThrow(refused);
    await expect(agent(ctx, { purpose: 'demo.title', input: {} })).rejects.toThrow(
      '"demo.title" is a call: use ai.run() or ai.stream()',
    );
    expect(await t.app.orm.em.fork().count(AiCall, { requestId: ctx.requestId })).toBe(0);
  });
});

describe('ai.run with tools', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ modules: [ai, demo] });
  });
  afterAll(async () => t?.close());

  it('runs the tool loop and logs its steps; without tools it stays a one-shot call', async () => {
    reads.length = 0;
    const ctx = t.app.ctx();
    const result = await run<string>(ctx, { purpose: 'demo.title', input: {}, tools });
    expect(result).toMatchObject({ status: 'ok', output: 'Counting by tens' });
    expect(reads).toEqual(['tip-1']);
    const call = await t.app.orm.em.fork().findOneOrFail(AiCall, { id: result.callId });
    expect(call.steps).toEqual([
      {
        text: '',
        toolCalls: [
          { tool: 'read_item', input: { key: 'tip-1' }, output: { text: 'Count by tens.' } },
        ],
      },
      { text: 'Counting by tens', toolCalls: [] },
    ]);

    const plain = await run<string>(ctx, { purpose: 'demo.title', input: {} });
    expect(plain).toMatchObject({ status: 'ok', output: 'Counting by tens' });
    expect(reads).toEqual(['tip-1']);
    const one = await t.app.orm.em.fork().findOneOrFail(AiCall, { id: plain.callId });
    expect(one).toMatchObject({ steps: null, output: 'Counting by tens' });
  });

  it("runs the purpose's check on the answer", async () => {
    await expect(run(t.app.ctx(), { purpose: 'demo.picky', input: {} })).rejects.toThrow(
      'demo.picky: check_failed (mentions tens)',
    );
  });
});

describe('ai.agent on Google Vertex AI, recorded', () => {
  let t: TestApp;
  let dir: string;
  const vertex = aiModule({
    classes: { authoring: { providers: ['google-vertex'] } },
    profiles: {
      'demo.review': {
        ...profile(),
        candidates: [{ provider: 'google-vertex', model: 'gemini-test' }],
      },
    },
    prices: { 'gemini-test': { input: 2, output: 10 } },
  });
  /** One streamed model step from Vertex: its parts and its tokens in and out. */
  const sse = (parts: object[], [tokensIn, tokensOut]: [number, number]) => {
    const chunk = {
      candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }],
      usageMetadata: {
        promptTokenCount: tokensIn,
        candidatesTokenCount: tokensOut,
        totalTokenCount: tokensIn + tokensOut,
      },
    };
    return new Response(`data: ${JSON.stringify(chunk)}\n\n`, {
      headers: { 'content-type': 'text/event-stream' },
    });
  };
  // Gemini signs its thinking; the signature goes back with the call.
  const call = (name: string, args: object) => ({
    functionCall: { name, args },
    thoughtSignature: 'sig',
  });

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ape-record-'));
    // Record mode against a fake Vertex endpoint: no network, no real key.
    t = await createTestApp({
      modules: [vertex, demo],
      env: { APE_AI_MODE: 'record', APE_ALLOW_LIVE_AI: '1', GOOGLE_VERTEX_API_KEY: 'test-key' },
    });
  });
  afterAll(async () => {
    await t?.close();
    await rm(dir, { recursive: true, force: true });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("runs the loop on a provider, and records each step's tool calls and the typed output", async () => {
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    const answers = [
      sse([call('read_item', { key: 'tip-1' })], [100, 5]),
      sse([call('count_words', { text: 'Count by tens.' })], [120, 5]),
      sse([{ text: '{"passed":true,"reasons":[]}' }], [150, 10]),
    ];
    const bodies: { generationConfig?: { responseMimeType?: string } }[] = [];
    vi.stubGlobal('fetch', async (_url: string | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body ?? '{}')));
      const answer = answers.shift();
      if (!answer) throw new Error('No more answers');
      return answer;
    });
    const ctx: Ctx = { ...t.app.ctx(), job: { name: 'demo.review_set', key: 'job-2' } };
    const result = await agent<Review>(ctx, { purpose: 'demo.review', input: {}, tools });
    expect(result).toMatchObject({ status: 'ok', output: { passed: true, reasons: [] } });
    expect(bodies).toHaveLength(3);
    expect(bodies[0]?.generationConfig?.responseMimeType).toBe('application/json');

    const row = await t.app.orm.em.fork().findOneOrFail(AiCall, { id: result.callId });
    expect(row).toMatchObject({ provider: 'google-vertex', tokensIn: 370, tokensOut: 20 });
    expect(Number(row.costMicroUsd)).toBe(370 * 2 + 20 * 10);
    expect(row.steps?.map((s) => s.toolCalls.map((c) => c.output))).toEqual([
      [{ text: 'Count by tens.' }],
      [{ words: 3 }],
      [],
    ]);
    const saved = await readFile(join(dir, '.ape', 'ai-fixtures', 'demo.review.json'), 'utf8');
    expect(JSON.parse(saved)).toEqual([
      {
        output: { passed: true, reasons: [] },
        toolSteps: [
          [{ tool: 'read_item', input: { key: 'tip-1' } }],
          [{ tool: 'count_words', input: { text: 'Count by tens.' } }],
        ],
        usage: { inputTokens: 370, outputTokens: 20 },
      },
    ]);
  });
});
