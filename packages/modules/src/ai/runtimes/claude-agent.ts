import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  EffortLevel,
  HookCallback,
  Options,
  Query,
  SDKMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { BUFFCORE_VERSION, type Ctx, type PurposeDef } from '@buffcore/server';
import { z } from 'zod';
import { checkInput, promptFor, recordFixture } from '../call.ts';
import type { CandidateSpec } from '../config.ts';
import {
  type Attempt,
  blank,
  DEFAULT_MAX_STEPS,
  type LoopOptions,
  limitsOf,
  recorded,
} from '../loop.ts';
import type { AiTool } from '../tools.ts';
import {
  PREFIX,
  type Reading,
  reading,
  readMessage,
  SERVER,
  STRUCTURED_OUTPUT,
} from './claude-agent-messages.ts';

/**
 * The `claude-agent` runtime: an agent purpose run by Anthropic's Claude Agent SDK, locked down.
 * The SDK starts the Claude Code CLI as a child process, which could use a person's Claude.ai or
 * Claude Code sign-in on the machine. A product never runs on one, so a run:
 *
 * - starts only with the product's `ANTHROPIC_API_KEY`, passed explicitly;
 * - gives the CLI an empty folder of its own as its home, config, temp and working folder, removed
 *   after the run, and none of the machine's environment beyond the system's paths;
 * - offers no built-in tool (shell, files, web, subagents), only the product's tools, and denies
 *   any other tool before it runs;
 * - stops, refused, when the CLI reports another sign-in or another tool.
 *
 * In fixture mode the purpose's fixture replays through the shared tool loop instead (run.ts).
 */

/** The machine's environment the CLI may see: the system's paths, never a person's settings or keys. */
const SYSTEM_VARS = ['PATH', 'PATHEXT', 'SystemRoot', 'COMSPEC'] as const;

/** The CLI's whole environment: the product's key, the run's own folder, no nonessential traffic. */
export function agentEnv(key: string, dir: string, maxOutputTokens: number) {
  const system = SYSTEM_VARS.flatMap((name) => {
    const value = process.env[name];
    return value ? [[name, value] as const] : [];
  });
  return {
    ...Object.fromEntries(system),
    ANTHROPIC_API_KEY: key,
    CLAUDE_CONFIG_DIR: join(dir, '.claude'),
    HOME: dir,
    USERPROFILE: dir,
    TMPDIR: dir,
    TEMP: dir,
    TMP: dir,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(maxOutputTokens),
    CLAUDE_AGENT_SDK_CLIENT_APP: `buffape-buffcore/${BUFFCORE_VERSION}`,
  };
}

/** How much the model thinks, in the SDK's words. */
const EFFORT: Record<NonNullable<CandidateSpec['limits']['reasoning']>, EffortLevel> = {
  none: 'low',
  minimal: 'low',
  low: 'low',
  medium: 'medium',
  high: 'high',
};

/**
 * The gate the CLI asks before any tool runs: only the named tools, and an MCP tool only from the
 * server this process registered.
 */
export const onlyTools =
  (allowed: ReadonlySet<string>): HookCallback =>
  async (input) => {
    if (input.hook_event_name !== 'PreToolUse') return {};
    const ours =
      allowed.has(input.tool_name) && (!input.mcp_server || input.mcp_server.source === 'sdk');
    if (ours) return {};
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: `Only the product's tools run here; ${input.tool_name} is not one.`,
      },
    };
  };

/** A tool's input as the SDK takes it: the fields of an object schema. */
function shapeOf(name: string, input: z.ZodType): z.ZodRawShape {
  const { shape } = input as { shape?: z.ZodRawShape };
  if (!shape)
    throw new Error(`The tool "${name}" needs an object input (z.object) on claude-agent`);
  return shape;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Sdk = typeof import('@anthropic-ai/claude-agent-sdk');

/**
 * The SDK, loaded when a purpose first runs here: it is an optional peer, so a product that runs
 * `claude-agent` adds it to its own dependencies. Missing, the attempt fails like any other error,
 * and the next candidate or the product's fallback answers.
 */
export async function loadSdk(): Promise<Sdk | { missing: string }> {
  try {
    return await import('@anthropic-ai/claude-agent-sdk');
  } catch (e) {
    return {
      missing: `claude-agent needs @anthropic-ai/claude-agent-sdk: add it to the product's dependencies (${message(e)})`,
    };
  }
}

/** The product's tools as an in-process MCP server. A result gets the input check, as on `direct`. */
function toolServer(
  sdk: Sdk,
  tools: Readonly<Record<string, AiTool>>,
  forbidden: readonly string[],
) {
  return sdk.createSdkMcpServer({
    name: SERVER,
    // Always in the prompt: tool search is a built-in tool, which the runtime doesn't offer.
    alwaysLoad: true,
    tools: Object.entries(tools).map(([name, t]) =>
      sdk.tool(name, t.description, shapeOf(name, t.input), async (input) => {
        try {
          const output = await t.run(input);
          checkInput(output, forbidden);
          return { content: [{ type: 'text', text: JSON.stringify(output) ?? 'null' }] };
        } catch (e) {
          return { content: [{ type: 'text', text: message(e) }], isError: true };
        }
      }),
    ),
  });
}

export interface AgentRun {
  spec: CandidateSpec;
  system: string;
  key: string;
  /** The run's own folder: the CLI's working folder, home, config and temp. */
  dir: string;
  maxSteps: number;
  schema: z.ZodType | undefined;
  /** The only tools the CLI may offer or call: the product's (`mcp__tools__<name>`) and the typed answer's. */
  allowed: ReadonlySet<string>;
  stop: AbortController;
}

/** The SDK's options for one run; `mcpServers` carries the product's tools. */
export function agentOptions(run: AgentRun, mcpServers: Options['mcpServers']): Options {
  const { spec, schema } = run;
  return {
    model: spec.model,
    // The purpose's instructions are the whole system prompt.
    systemPrompt: run.system,
    // No built-in tool: no shell, files, web or subagents.
    tools: [],
    mcpServers,
    strictMcpConfig: true,
    allowedTools: [...run.allowed],
    permissionMode: 'dontAsk',
    hooks: { PreToolUse: [{ hooks: [onlyTools(run.allowed)] }] },
    // No settings files, CLAUDE.md, transcripts on disk, or @file and /command expansion.
    settingSources: [],
    persistSession: false,
    verbatimPrompts: true,
    maxTurns: run.maxSteps,
    ...(spec.limits.reasoning ? { effort: EFFORT[spec.limits.reasoning] } : {}),
    ...(schema ? { outputFormat: { type: 'json_schema', schema: z.toJSONSchema(schema) } } : {}),
    cwd: run.dir,
    env: agentEnv(run.key, run.dir, spec.limits.maxOutputTokens),
    abortController: run.stop,
  };
}

/** Reads the run's messages to its result, or until one breaks a rule: then the run is refused. */
async function readAll(messages: AsyncIterable<SDKMessage>, r: Reading, signal: AbortSignal) {
  try {
    for await (const m of messages) {
      const refused = readMessage(r, m);
      if (refused) {
        Object.assign(r.attempt, { status: 'refused', error: refused });
        return;
      }
    }
  } catch (e) {
    if (!signal.aborted) Object.assign(r.attempt, { status: 'error', error: message(e) });
  }
}

/** Stopped by its caller or its time limit, or ended without a result: the attempt says so. */
function settle({ attempt, ended }: Reading, signal: AbortSignal): void {
  if (attempt.status !== 'refused' && signal.aborted) {
    Object.assign(
      attempt,
      signal.reason === 'aborted'
        ? { status: 'aborted' }
        : { status: 'timeout', error: String(signal.reason) },
    );
  } else if (attempt.status === 'ok' && !ended) {
    Object.assign(attempt, { status: 'error', error: 'the agent ended without a result' });
  }
}

/** Runs an agent purpose on the Claude Agent SDK. A model failure never throws: the attempt says. */
export async function runClaudeAgent(
  ctx: Ctx,
  purpose: PurposeDef,
  spec: CandidateSpec,
  options: LoopOptions,
  locale: string,
): Promise<Attempt> {
  if (ctx.app.env.APE_ENV === 'test' && !ctx.app.env.APE_ALLOW_LIVE_AI) {
    throw new Error('Live AI in a test process needs APE_ALLOW_LIVE_AI=1');
  }
  const key = ctx.app.env.ANTHROPIC_API_KEY;
  if (!key) {
    return blank(
      'refused',
      "claude-agent runs only with the product's ANTHROPIC_API_KEY, never a Claude.ai or Claude Code sign-in",
    );
  }
  const sdk = await loadSdk();
  if ('missing' in sdk) return blank('error', sdk.missing);
  const tools = options.tools ?? {};
  const names = Object.keys(tools).map((name) => `${PREFIX}${name}`);
  const server = toolServer(sdk, tools, options.forbidden ?? []);
  const { system, prompt } = promptFor(purpose, spec, options.input, locale);
  const dir = await mkdtemp(join(tmpdir(), 'ape-agent-'));
  await mkdir(join(dir, '.claude'));
  const run: AgentRun = {
    ...{ spec, system, key, dir, schema: purpose.output, stop: new AbortController() },
    maxSteps: spec.limits.maxSteps ?? DEFAULT_MAX_STEPS,
    allowed: new Set(purpose.output ? [...names, STRUCTURED_OUTPUT] : names),
  };
  const r = reading(blank('ok'), run.allowed, run.schema, run.maxSteps, options.onText);
  const limits = limitsOf(spec, options);
  const halt = () => run.stop.abort(limits.signal.reason);
  if (limits.signal.aborted) halt();
  else limits.signal.addEventListener('abort', halt, { once: true });

  let q: Query | undefined;
  try {
    // Starting can fail too (e.g. the CLI's binary for this platform isn't installed).
    q = sdk.query({ prompt, options: agentOptions(run, { [SERVER]: server }) });
    await readAll(q, r, limits.signal);
  } catch (e) {
    Object.assign(r.attempt, { status: 'error', error: message(e) });
  } finally {
    q?.close();
    limits.done();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
  settle(r, limits.signal);
  if (r.attempt.status === 'ok' && ctx.app.env.APE_AI_MODE === 'record') {
    await recordFixture(purpose.key, recorded(purpose, r.attempt));
  }
  return r.attempt;
}
