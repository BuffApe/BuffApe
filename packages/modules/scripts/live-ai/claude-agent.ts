// The claude-agent runtime's live check, run by hand (outside `pnpm verify`):
//   pnpm --filter @buffcore/modules exec tsx scripts/live-ai/claude-agent.ts
//   APE_ALLOW_LIVE_AI=1 pnpm --filter @buffcore/modules exec tsx scripts/live-ai/claude-agent.ts
// (Here rather than beside the root's scripts/live-ai/openai.ts: it needs zod, which the root lacks.)
//
// 1. The preflight, free and needing no key: the real Claude Code CLI, started with the runtime's
//    options and a placeholder key, signs in with that key only (not the machine's Claude Code
//    sign-in), offers the model only the product's tool and keeps its files in the run's folder.
//    No prompt is sent, so no model is called. (As a test in `pnpm verify` it started the CLI
//    beside vitest's workers, and on Windows some of them crashed as they started.)
// 2. With APE_ALLOW_LIVE_AI=1 and ANTHROPIC_API_KEY (a Claude Console key, from the environment or
//    apps/playground/.env; it costs a few cents): one agent run with two tools in a job's context,
//    on a throwaway database. Prints the row (the model that served, steps, tokens, cost, time)
//    and exits 1 unless the run is ok, called both tools, answered typed and has a cost.
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
// biome-ignore lint/style/noRestrictedImports: the preflight starts the CLI itself, with no prompt
import { createSdkMcpServer, query, tool } from '@anthropic-ai/claude-agent-sdk';
import { defineModule } from '@buffcore/server';
import { createTestApp } from '@buffcore/server/testing';
import { z } from 'zod';
import { AiCall, agent, aiModule, defineTool } from '../../src/ai/index.ts';
import { agentOptions } from '../../src/ai/runtimes/claude-agent.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

// A pinned model and its list price in USD per million tokens: change them together. The row
// keeps the SDK's reported cost; the price counts only if the SDK doesn't know the model.
const MODEL = 'claude-opus-5-5';
const PRICE = { input: 4, output: 20 };

const Review = z.object({ words: z.number(), passed: z.boolean() });
const PROFILE = {
  runtime: 'claude-agent',
  instructions: 'v1',
  limits: { maxOutputTokens: 2000, timeoutMs: 120_000, maxSteps: 6, reasoning: 'low' },
} as const;

const live = defineModule({
  key: 'live',
  description: 'The claude-agent live check.',
  purposes: [
    {
      key: 'live.review',
      class: 'authoring',
      kind: 'agent',
      instructions: {
        v1: 'Read the note with read_note, count its words with count_words, then answer: the word count, and whether the note has fewer than ten words.',
      },
      output: Review,
    },
  ],
});

const ai = aiModule({
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: {
    'live.review': { ...PROFILE, candidates: [{ provider: 'anthropic', model: MODEL }] },
  },
  prices: { [MODEL]: PRICE },
});

const ran: string[] = [];
const tools = {
  read_note: defineTool({
    description: 'Reads the note to review.',
    input: z.object({}),
    run: () => {
      ran.push('read_note');
      return { text: 'Count by tens to one hundred.' };
    },
  }),
  count_words: defineTool({
    description: 'Counts the words of a text.',
    input: z.object({ text: z.string() }),
    run: ({ text }) => {
      ran.push('count_words');
      return { words: text.trim().split(/\s+/).length };
    },
  }),
};

/** Starts the CLI as a run would, with no prompt; returns what breaks a rule, if anything. */
async function preflight(): Promise<string[]> {
  const dir = await mkdtemp(join(tmpdir(), 'ape-agent-'));
  await mkdir(join(dir, '.claude'));
  const server = createSdkMcpServer({
    name: 'tools',
    alwaysLoad: true,
    tools: [tool('read_note', 'Reads the note.', {}, async () => ({ content: [] }))],
  });
  const options = agentOptions(
    {
      spec: { ...PROFILE, provider: 'anthropic', model: MODEL },
      system: 'Read the note.',
      key: 'sk-ant-preflight-not-a-key',
      dir,
      maxSteps: 3,
      schema: undefined,
      allowed: new Set(['mcp__tools__read_note']),
      stop: new AbortController(),
    },
    { tools: server },
  );
  let send = () => {};
  const never = (async function* () {
    await new Promise<void>((resolve) => {
      send = resolve;
    });
  })();
  const started = performance.now();
  const q = query({ prompt: never, options });
  const problems: string[] = [];
  try {
    const { account } = await q.initializationResult();
    console.log(`preflight: the CLI started in ${Math.round(performance.now() - started)} ms`);
    if (account.apiKeySource !== 'ANTHROPIC_API_KEY') problems.push('it ignored the given key');
    if (account.email || account.subscriptionType || account.tokenSource !== 'none') {
      problems.push("it signed in with the machine's Claude.ai or Claude Code account");
    }
    // What it would send a model, counted locally: the product's tool and a few tokens of prompt.
    const context = await q.getContextUsage({ detail: 'summary' });
    const offered = context.mcpTools.map((t) => t.name).join(', ');
    if (offered !== 'mcp__tools__read_note') problems.push(`it offers these MCP tools: ${offered}`);
    const sent = context.categories.filter((c) => c.kind === 'used' || c.kind === 'deferred');
    const ours = context.mcpTools.reduce((sum, t) => sum + t.tokens, 0);
    const rest = sent.reduce((sum, c) => sum + c.tokens, 0) - ours;
    if (rest >= 50)
      problems.push(`it would send ${rest} tokens besides the tool (built-in tools?)`);
    if (context.memoryFiles.length > 0) problems.push('it reads memory files');
    if (!(await readdir(join(dir, '.claude'))).includes('.claude.json')) {
      problems.push("its config isn't in the run's folder");
    }
  } finally {
    q.close();
    send();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  return problems;
}

/** One paid agent run with two tools; 0 when it is ok, used both tools, answered typed and cost. */
async function liveRun(key: string): Promise<number> {
  const t = await createTestApp({
    modules: [ai, live],
    env: { APE_AI_MODE: 'live', APE_ALLOW_LIVE_AI: '1', ANTHROPIC_API_KEY: key },
  });
  try {
    // Agents run only in a job: this is the context the worker gives one.
    const ctx = { ...t.app.ctx(), job: { name: 'live.check', key: 'live-1' } };
    const started = performance.now();
    const answer = await agent<z.infer<typeof Review>>(ctx, {
      purpose: 'live.review',
      input: { note: 'the note to review' },
      tools,
    });
    const ms = Math.round(performance.now() - started);
    const row = await t.app.orm.em.fork().findOneOrFail(AiCall, { id: answer.callId });
    const cost = Number(row.costMicroUsd);
    const steps = (row.steps ?? []).map((s) => s.toolCalls.map((c) => c.tool).join('+') || 'text');
    console.log(
      `${row.status}, ${row.runtime} ${row.provider} ${row.model}, steps ${steps.join(' > ')}, ${row.tokensIn} in / ${row.tokensOut} out, ${cost} micro-USD, ${ms} ms: ${JSON.stringify(answer.output)}`,
    );
    const typed = Review.safeParse(answer.output).success;
    const both = ran.includes('read_note') && ran.includes('count_words');
    return row.status === 'ok' && typed && both && cost > 0 ? 0 : 1;
  } finally {
    await t.close();
  }
}

async function main(): Promise<number> {
  const problems = await preflight();
  if (problems.length > 0) {
    console.error(`preflight failed: ${problems.join('; ')}`);
    return 1;
  }
  console.log("preflight: only the given key, only the product's tool, files in the run's folder");
  // The flag comes from the command line, never from a file.
  if (process.env.APE_ALLOW_LIVE_AI !== '1') {
    console.log('The live run calls Anthropic and costs money: run it with APE_ALLOW_LIVE_AI=1');
    return 0;
  }
  const envFile = join(root, 'apps', 'playground', '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    console.error('Set ANTHROPIC_API_KEY (a Claude Console key): the runtime never uses a sign-in');
    return 1;
  }
  return liveRun(key);
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
