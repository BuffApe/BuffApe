import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  HookInput,
  ModelUsage,
  NonNullableUsage,
  Options,
  SDKAssistantMessage,
  SDKMessage,
  SDKResultMessage,
  SDKSystemMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { type Ctx, defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { agent } from '../agent.ts';
import { onCandidate, type ProfileSpec } from '../config.ts';
import { AiCall } from '../entities.ts';
import { aiModule } from '../manifest.ts';
import { defineTool } from '../tools.ts';
import { agentEnv, onlyTools, runClaudeAgent } from './claude-agent.ts';

// The claude-agent runtime against a fake Claude Code CLI that replays recorded SDK messages. Like
// the CLI, it asks the runtime's PreToolUse gate before a tool runs and runs the product's tools
// through the in-process MCP server. No process starts and no model is called.

type Tool = { name: string; handler: (input: unknown, extra: unknown) => Promise<unknown> };

const cli = vi.hoisted(() => {
  const state = {
    /** What the CLI sends, in order. */
    script: [] as SDKMessage[],
    /** The options of each run the runtime started. */
    runs: [] as Options[],
    /** Called as the CLI starts, with the run's options. */
    onStart: undefined as ((options: Options) => Promise<void>) | undefined,
    closed: 0,
  };
  async function runTool(options: Options, block: { id: string; name: string; input: unknown }) {
    const signal = options.abortController?.signal ?? new AbortController().signal;
    const gate = options.hooks?.PreToolUse?.[0]?.hooks[0];
    const input = {
      hook_event_name: 'PreToolUse' as const,
      tool_name: block.name,
      tool_input: block.input,
      tool_use_id: block.id,
      ...{ session_id: 's', transcript_path: '', cwd: '' },
    };
    const verdict = await gate?.(input, block.id, { signal });
    if (JSON.stringify(verdict).includes('"deny"')) return;
    const server = options.mcpServers?.tools as unknown as { definitions: Tool[] } | undefined;
    const tool = server?.definitions.find((d) => `mcp__tools__${d.name}` === block.name);
    await tool?.handler(block.input, {});
  }
  function query({ options }: { prompt: unknown; options: Options }) {
    state.runs.push(options);
    const signal = options.abortController?.signal ?? new AbortController().signal;
    async function* replay() {
      await state.onStart?.(options);
      for (const m of state.script) {
        if (signal.aborted) throw new Error('Claude Code process aborted by user');
        yield m;
        if (m.type !== 'assistant') continue;
        for (const block of m.message.content)
          if (block.type === 'tool_use') await runTool(options, block);
      }
    }
    return Object.assign(replay(), { close: () => void state.closed++ });
  }
  return { state, query };
});

vi.mock('@anthropic-ai/claude-agent-sdk', async (importOriginal) => {
  const real = await importOriginal<typeof import('@anthropic-ai/claude-agent-sdk')>();
  return {
    ...real,
    query: vi.fn(cli.query),
    // The real server, with its tool definitions in reach of the fake CLI.
    createSdkMcpServer: (o: Parameters<typeof real.createSdkMcpServer>[0]) => ({
      ...real.createSdkMcpServer(o),
      definitions: o.tools ?? [],
    }),
  };
});

const MODEL = 'claude-opus-5-5';
const KEY = 'sk-ant-test-product-key';
const Review = z.object({ passed: z.boolean(), reasons: z.array(z.string()) });
type Review = z.infer<typeof Review>;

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

const review = {
  key: 'demo.review',
  class: 'authoring',
  kind: 'agent',
  instructions: { v1: 'Read the item, then say whether it passes.' },
  output: Review,
} as const;
const demo = defineModule({
  key: 'demo',
  description: 'A product module with agents on the Claude Agent SDK.',
  purposes: [
    review,
    { ...review, key: 'demo.note', output: undefined },
    { ...review, key: 'demo.slow' },
    { ...review, key: 'demo.pair' },
  ],
});

const spec = (limits: Partial<ProfileSpec['limits']> = {}): ProfileSpec => ({
  runtime: 'claude-agent',
  candidates: [{ provider: 'anthropic', model: MODEL }],
  instructions: 'v1',
  limits: { maxOutputTokens: 400, timeoutMs: 4000, maxSteps: 4, reasoning: 'low', ...limits },
});
const ai = aiModule({
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: {
    'demo.review': spec(),
    'demo.note': spec(),
    'demo.slow': spec({ timeoutMs: 100 }),
    'demo.pair': {
      ...spec(),
      candidates: [
        { provider: 'anthropic', model: MODEL },
        { provider: 'anthropic', model: 'claude-sonnet-5-5' },
      ],
    },
  },
  // Priced by tokens this would be 4700 * 1 + 150 * 5: the row keeps the SDK's cost instead.
  prices: { [MODEL]: { input: 1, output: 5 } },
  fixtures: { 'demo.review': [{ output: { passed: true, reasons: [] } }] },
});

// Recorded messages, written from the SDK's message types. A model response's `message` is the
// Messages API's; only the fields the runtime reads are filled.
let ids = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}` as const;
const session = { session_id: 'session-1' };
const OURS = ['mcp__tools__read_item', 'mcp__tools__count_words', 'StructuredOutput'];

const init = (more: Partial<SDKSystemMessage> = {}): SDKMessage => ({
  type: 'system',
  subtype: 'init',
  apiKeySource: 'ANTHROPIC_API_KEY',
  claude_code_version: '2.1.283',
  cwd: '/run',
  tools: OURS,
  mcp_servers: [{ name: 'tools', status: 'connected', source: 'sdk' }],
  model: MODEL,
  permissionMode: 'dontAsk',
  slash_commands: [],
  output_style: 'default',
  skills: [],
  plugins: [],
  uuid: uuid(),
  ...session,
  ...more,
});
type Block =
  | { type: 'text'; text: string }
  | { type: 'tool_use' | 'server_tool_use'; id: string; name: string; input: unknown };
const assistant = (id: string, content: Block[], [input, output]: number[]): SDKMessage => ({
  type: 'assistant',
  message: {
    id,
    type: 'message',
    role: 'assistant',
    model: MODEL,
    content,
    stop_reason: null,
    usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: 0 },
  } as unknown as SDKAssistantMessage['message'],
  parent_tool_use_id: null,
  uuid: uuid(),
  ...session,
});
/** The CLI's own message for a failed request: not a model's, its model "<synthetic>". */
const synthetic = (text: string): SDKMessage => {
  const m = assistant('msg_synthetic', [{ type: 'text', text }], [0, 0]) as SDKAssistantMessage;
  return {
    ...m,
    message: { ...m.message, model: '<synthetic>' },
    error: 'authentication_failed' as const,
  };
};
const use = (id: string, name: string, input: unknown): Block => ({
  type: 'tool_use',
  id,
  name,
  input,
});
const toolResult = (id: string, text: string, isError = false): SDKMessage => ({
  type: 'user',
  message: {
    role: 'user',
    content: [
      {
        type: 'tool_result',
        tool_use_id: id,
        content: [{ type: 'text', text }],
        is_error: isError,
      },
    ],
  },
  parent_tool_use_id: null,
  ...session,
});
const usage = (costUSD: number, more: Partial<ModelUsage> = {}): ModelUsage => ({
  inputTokens: 1200,
  outputTokens: 150,
  cacheReadInputTokens: 3000,
  cacheCreationInputTokens: 500,
  webSearchRequests: 0,
  costUSD,
  contextWindow: 1_000_000,
  maxOutputTokens: 128_000,
  ...more,
});
const result = (more: Partial<SDKResultMessage> = {}): SDKMessage =>
  ({
    type: 'result',
    subtype: 'success',
    duration_ms: 900,
    duration_api_ms: 800,
    is_error: false,
    num_turns: 3,
    result: '',
    stop_reason: 'end_turn',
    total_cost_usd: 0.0321,
    usage: {} as NonNullableUsage,
    modelUsage: { [MODEL]: usage(0.0321) },
    permission_denials: [],
    uuid: uuid(),
    ...session,
    ...more,
  }) as SDKMessage;

/** A review that reads an item, counts its words and answers typed: three model responses. */
const reviewRun = (): SDKMessage[] => [
  init(),
  assistant('msg_1', [{ type: 'text', text: 'Reading it.' }], [1000, 20]),
  assistant('msg_1', [use('tu_1', 'mcp__tools__read_item', { key: 'tip-1' })], [1000, 40]),
  toolResult('tu_1', '{"text":"Count by tens."}'),
  assistant(
    'msg_2',
    [use('tu_2', 'mcp__tools__count_words', { text: 'Count by tens.' })],
    [1500, 30],
  ),
  toolResult('tu_2', '{"words":3}'),
  assistant('msg_3', [use('tu_3', 'StructuredOutput', { passed: true, reasons: [] })], [2000, 50]),
  toolResult('tu_3', 'Structured output provided successfully'),
  result({ structured_output: { passed: true, reasons: [] } } as Partial<SDKResultMessage>),
];

describe('the claude-agent runtime', () => {
  let t: TestApp;
  let dir: string;
  const inJob = (): Ctx => ({ ...t.app.ctx(), job: { name: 'demo.review_set', key: 'job-1' } });
  const row = (id: string) => t.app.orm.em.fork().findOneOrFail(AiCall, { id });
  const lastRow = async (ctx: Ctx) =>
    (await t.app.orm.em.fork().find(AiCall, { requestId: ctx.requestId }))[0];

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ape-record-'));
    // Record mode: live calls, saved as fixtures. The fake CLI answers them.
    t = await createTestApp({
      modules: [ai, demo],
      env: { APE_AI_MODE: 'record', APE_ALLOW_LIVE_AI: '1', ANTHROPIC_API_KEY: KEY },
    });
  });
  afterAll(async () => {
    await t?.close();
    await rm(dir, { recursive: true, force: true });
  });
  beforeEach(() => {
    Object.assign(cli.state, { script: [], runs: [], onStart: undefined, closed: 0 });
    reads.length = 0;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("maps recorded SDK messages to steps, tokens and the SDK's cost, with the tools run for real", async () => {
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    cli.state.script = reviewRun();
    const answer = await agent<Review>(inJob(), { purpose: 'demo.review', input: {}, tools });
    expect(answer).toMatchObject({ status: 'ok', output: { passed: true, reasons: [] } });
    expect(reads).toEqual(['tip-1']);
    expect(cli.state.closed).toBe(1);

    const call = await row(answer.callId);
    expect(call).toMatchObject({
      runtime: 'claude-agent',
      provider: 'anthropic',
      model: MODEL,
      status: 'ok',
      tokensIn: 1200 + 3000 + 500,
      tokensOut: 150,
      output: { passed: true, reasons: [] },
    });
    expect(Number(call.costMicroUsd)).toBe(32_100);
    expect(call.steps).toEqual([
      {
        text: 'Reading it.',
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
    // Record mode saves it as a fixture that replays on any runtime.
    const saved = await readFile(join(dir, '.ape', 'ai-fixtures', 'demo.review.json'), 'utf8');
    expect(JSON.parse(saved)).toEqual([
      expect.objectContaining({
        output: { passed: true, reasons: [] },
        toolSteps: [
          [{ tool: 'read_item', input: { key: 'tip-1' } }],
          [{ tool: 'count_words', input: { text: 'Count by tens.' } }],
        ],
      }),
    ]);
  });

  it("prices the tokens when the SDK guessed a model's price, and counts the steps of a run without a result", async () => {
    cli.state.script = [
      init({ tools: OURS.slice(0, 2) }),
      assistant('msg_1', [{ type: 'text', text: 'It passes.' }], [800, 12]),
      result({
        result: 'It passes.',
        modelUsage: { [MODEL]: usage(0.5, { costBasis: 'unknown' }) },
      }),
    ];
    const note = await agent<string>(inJob(), { purpose: 'demo.note', input: {}, tools });
    expect(note).toMatchObject({ status: 'ok', output: 'It passes.' });
    expect(Number((await row(note.callId)).costMicroUsd)).toBe(4700 * 1 + 150 * 5);

    cli.state.script = [
      init({ tools: [] }),
      assistant('msg_1', [{ type: 'text', text: 'Hm' }], [800, 12]),
    ];
    const ctx = inJob();
    await expect(agent(ctx, { purpose: 'demo.note', input: {} })).rejects.toThrow(
      'demo.note: error (the agent ended without a result)',
    );
    expect(await lastRow(ctx)).toMatchObject({
      tokensIn: 800,
      tokensOut: 12,
      steps: [{ text: 'Hm' }],
    });
  });

  it('refuses to start without the product key, whatever key the machine has', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-from-the-machine');
    const ctx = inJob();
    const keyless = {
      ...ctx,
      app: { ...ctx.app, env: { ...ctx.app.env, ANTHROPIC_API_KEY: undefined } },
    };
    const first = onCandidate(spec(), { provider: 'anthropic', model: MODEL });
    const attempt = await runClaudeAgent(keyless, review, first, { input: {}, tools }, 'en');
    expect(attempt).toMatchObject({
      status: 'refused',
      error:
        "claude-agent runs only with the product's ANTHROPIC_API_KEY, never a Claude.ai or Claude Code sign-in",
    });
    expect(cli.state.runs).toEqual([]);
  });

  it('passes the key explicitly, and gives the CLI an empty folder of its own and nothing else of the machine', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-from-the-machine');
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'a-token');
    vi.stubEnv('CLAUDE_CODE_OAUTH_TOKEN', 'an-oauth-token');
    vi.stubEnv('ANTHROPIC_BASE_URL', 'https://elsewhere.example');
    vi.stubEnv('CLAUDE_CONFIG_DIR', join(tmpdir(), 'a-person-s-claude'));
    const folders: string[][] = [];
    cli.state.onStart = async (options) => {
      folders.push(
        await readdir(options.cwd ?? ''),
        await readdir(join(options.cwd ?? '', '.claude')),
      );
    };
    cli.state.script = reviewRun();
    await agent(inJob(), { purpose: 'demo.review', input: {}, tools });
    cli.state.script = reviewRun();
    await agent(inJob(), { purpose: 'demo.review', input: {}, tools });

    const [first, second] = cli.state.runs;
    const env = first?.env ?? {};
    const run = first?.cwd ?? '';
    expect(env).toMatchObject({
      ANTHROPIC_API_KEY: KEY,
      CLAUDE_CONFIG_DIR: join(run, '.claude'),
      HOME: run,
      USERPROFILE: run,
      TEMP: run,
      TMP: run,
      TMPDIR: run,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    });
    const machine = ['PATH', 'PATHEXT', 'SystemRoot', 'COMSPEC'];
    const own = Object.keys(env).filter((name) => !machine.includes(name));
    expect(own.sort()).toEqual(
      [
        'ANTHROPIC_API_KEY',
        'CLAUDE_AGENT_SDK_CLIENT_APP',
        'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC',
        'CLAUDE_CODE_MAX_OUTPUT_TOKENS',
        'CLAUDE_CONFIG_DIR',
        'HOME',
        'TEMP',
        'TMP',
        'TMPDIR',
        'USERPROFILE',
      ].sort(),
    );
    expect(run.startsWith(join(tmpdir(), 'ape-agent-'))).toBe(true);
    expect(second?.cwd).not.toBe(run);
    expect(folders).toEqual([['.claude'], [], ['.claude'], []]);
    expect(existsSync(run)).toBe(false);
    expect(first).toMatchObject({
      settingSources: [],
      persistSession: false,
      verbatimPrompts: true,
    });
    expect(Object.entries(agentEnv(KEY, run, 400))).toContainEqual(['PATH', process.env.PATH]);
  });

  it("offers no built-in tool, and its gate lets only the product's tools run", async () => {
    cli.state.script = reviewRun();
    await agent(inJob(), { purpose: 'demo.review', input: {}, tools });
    const [options] = cli.state.runs;
    expect(options).toMatchObject({
      tools: [],
      allowedTools: OURS,
      permissionMode: 'dontAsk',
      strictMcpConfig: true,
      systemPrompt:
        'Read the item, then say whether it passes.\n\nWrite for a reader whose language is en.',
      model: MODEL,
      maxTurns: 4,
      effort: 'low',
    });
    expect(Object.keys(options?.mcpServers ?? {})).toEqual(['tools']);

    // The CLI asks the gate before every tool runs.
    const gate = onlyTools(new Set(OURS));
    const hear = (input: object) =>
      gate({ session_id: 's', transcript_path: '', cwd: '', ...input } as HookInput, 'tu', {
        signal: new AbortController().signal,
      });
    const ask = async (tool_name: string, source?: string) => {
      const verdict = await hear({
        hook_event_name: 'PreToolUse',
        tool_name,
        tool_input: {},
        tool_use_id: 'tu',
        ...(source ? { mcp_server: { name: 'tools', source } } : {}),
      });
      return JSON.stringify(verdict).includes('"deny"') ? 'deny' : 'run';
    };
    expect(await ask('mcp__tools__read_item', 'sdk')).toBe('run');
    expect(await ask('StructuredOutput')).toBe('run');
    const builtIns = [
      'Bash',
      'PowerShell',
      'Write',
      'Edit',
      'Read',
      'WebFetch',
      'WebSearch',
      'Agent',
    ];
    for (const name of builtIns) expect(await ask(name)).toBe('deny');
    // A tool of the same name from a server the product didn't register.
    expect(await ask('mcp__tools__read_item', 'user')).toBe('deny');
    expect(await hear({ hook_event_name: 'Stop', stop_hook_active: false })).toEqual({});
  });

  it("stops, refused, when the CLI signs in another way, or offers or calls a tool that is not the product's", async () => {
    const refusedWith = async (script: SDKMessage[]) => {
      cli.state.script = script;
      const ctx = inJob();
      await expect(agent(ctx, { purpose: 'demo.review', input: {}, tools })).rejects.toThrow(
        'refused',
      );
      return lastRow(ctx);
    };
    const signedIn = await refusedWith([init({ apiKeySource: 'none' }), ...reviewRun().slice(1)]);
    expect(signedIn).toMatchObject({
      error: 'the Claude Agent SDK signed in with "none", not the product\'s ANTHROPIC_API_KEY',
      steps: null,
    });
    const offered = await refusedWith([
      init({ tools: [...OURS, 'Bash', 'Read'] }),
      ...reviewRun().slice(1),
    ]);
    expect(offered?.error).toBe(
      "the Claude Agent SDK offered tools that aren't the product's: Bash, Read",
    );
    const called = await refusedWith([
      init(),
      assistant('msg_1', [use('tu_1', 'Bash', { command: 'type .env' })], [900, 10]),
      ...reviewRun().slice(2),
    ]);
    expect(called?.error).toBe("it called a tool that isn't the product's: Bash");
    const searched = await refusedWith([
      init(),
      assistant(
        'msg_1',
        [{ type: 'server_tool_use', id: 'stu_1', name: 'web_search', input: { query: 'x' } }],
        [900, 10],
      ),
      ...reviewRun().slice(2),
    ]);
    expect(searched?.error).toBe("it called a tool that isn't the product's: web_search");
    expect(reads).toEqual([]);
    expect(cli.state.closed).toBe(4);
  });

  it('stops when its signal aborts or its time is up, and ends at the step cap without an answer', async () => {
    const stop = new AbortController();
    onRead = () => stop.abort();
    cli.state.script = reviewRun();
    let ctx = inJob();
    await expect(
      agent(ctx, { purpose: 'demo.review', input: {}, tools, signal: stop.signal }),
    ).rejects.toThrow('demo.review: aborted');
    onRead = () => {};
    expect((await lastRow(ctx))?.steps?.[0]?.toolCalls[0]?.tool).toBe('read_item');

    cli.state.onStart = (options) =>
      new Promise((resolve) =>
        options.abortController?.signal.addEventListener('abort', () => resolve()),
      );
    ctx = inJob();
    await expect(agent(ctx, { purpose: 'demo.slow', input: {} })).rejects.toThrow('timeout');
    expect(await lastRow(ctx)).toMatchObject({ status: 'timeout', error: 'over 100 ms' });
    cli.state.onStart = undefined;

    cli.state.script = [
      init(),
      result({ subtype: 'error_max_turns', errors: [] } as Partial<SDKResultMessage>),
    ];
    await expect(agent(inJob(), { purpose: 'demo.review', input: {}, tools })).rejects.toThrow(
      'demo.review: error (it used all 4 steps without answering)',
    );
    cli.state.script = [
      init(),
      result({ structured_output: { passed: 'yes' } } as Partial<SDKResultMessage>),
    ];
    await expect(agent(inJob(), { purpose: 'demo.review', input: {}, tools })).rejects.toThrow(
      'check_failed (output does not match the schema)',
    );
    cli.state.script = [
      init(),
      synthetic('Invalid API key'),
      result({ is_error: true, result: 'Invalid API key' }),
    ];
    ctx = inJob();
    await expect(agent(ctx, { purpose: 'demo.review', input: {}, tools })).rejects.toThrow(
      'demo.review: error (Invalid API key)',
    );
    expect(await lastRow(ctx)).toMatchObject({ model: MODEL });
  });

  it("logs a run whose CLI can't start as an error", async () => {
    vi.mocked(query).mockImplementationOnce(() => {
      throw new Error('Native CLI binary for win32-x64 not found.');
    });
    const ctx = inJob();
    await expect(agent(ctx, { purpose: 'demo.review', input: {}, tools })).rejects.toThrow(
      'demo.review: error (Native CLI binary for win32-x64 not found.)',
    );
    expect(await lastRow(ctx)).toMatchObject({ status: 'error', runtime: 'claude-agent' });
  });

  it('hands a run that fails before any output to the next candidate, on the Agent SDK too', async () => {
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    vi.mocked(query).mockImplementationOnce(() => {
      throw new Error('Overloaded.');
    });
    cli.state.script = reviewRun();
    const ctx = inJob();
    const answer = await agent<Review>(ctx, { purpose: 'demo.pair', input: {}, tools });
    expect(answer).toMatchObject({ status: 'ok', output: { passed: true, reasons: [] } });
    // The second candidate's run started on its own pinned model.
    expect(cli.state.runs.map((o) => o.model)).toEqual(['claude-sonnet-5-5']);
    const rows = await t.app.orm.em
      .fork()
      .find(AiCall, { requestId: ctx.requestId }, { orderBy: { id: 'asc' } });
    expect(rows.map((r) => [r.runtime, r.status, r.fallbackUsed, r.error])).toEqual([
      ['claude-agent', 'error', true, 'Overloaded.'],
      ['claude-agent', 'ok', false, null],
    ]);
    expect(rows[0]?.model).toBe(MODEL);
  });

  it("checks a tool's result like direct does, and tells the model when a tool fails", async () => {
    const leaky = defineTool({
      description: 'Reads a profile.',
      input: z.object({ id: z.string() }),
      run: () => ({ email: 'sam@example.com' }),
    });
    const broken = defineTool({
      description: 'Breaks.',
      input: z.object({}),
      run: () => {
        throw new Error('the store is down');
      },
    });
    // The CLI starts; the fake calls each tool as the model would, then the run ends unanswered.
    cli.state.script = [
      init({ tools: ['mcp__tools__leaky', 'mcp__tools__broken', 'StructuredOutput'] }),
    ];
    const outputs: unknown[] = [];
    cli.state.onStart = async (options) => {
      const server = options.mcpServers?.tools as unknown as { definitions: Tool[] };
      for (const d of server.definitions)
        outputs.push(await d.handler(d.name === 'leaky' ? { id: 'p1' } : {}, {}));
    };
    await expect(
      agent(inJob(), { purpose: 'demo.review', input: {}, tools: { leaky, broken } }),
    ).rejects.toThrow();
    expect(outputs).toEqual([
      { content: [{ type: 'text', text: 'Input contains contact details' }], isError: true },
      { content: [{ type: 'text', text: 'the store is down' }], isError: true },
    ]);
    const plain = defineTool({ description: 'Takes text.', input: z.string(), run: () => 1 });
    await expect(
      agent(inJob(), { purpose: 'demo.review', input: {}, tools: { plain } as never }),
    ).rejects.toThrow('The tool "plain" needs an object input (z.object) on claude-agent');
  });
});

describe('the claude-agent runtime with fixtures', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [ai, demo] });
  });
  afterAll(async () => t?.close());

  it('replays the fixture through the shared loop: no Agent SDK starts, and no key is needed', async () => {
    cli.state.runs = [];
    const ctx: Ctx = { ...t.app.ctx(), job: { name: 'demo.review_set', key: 'job-1' } };
    const answer = await agent<Review>(ctx, { purpose: 'demo.review', input: {}, tools });
    expect(answer).toMatchObject({ status: 'ok', output: { passed: true, reasons: [] } });
    expect(cli.state.runs).toEqual([]);
    const call = await t.app.orm.em.fork().findOneOrFail(AiCall, { id: answer.callId });
    expect(call).toMatchObject({ runtime: 'claude-agent', status: 'ok' });
  });
});
