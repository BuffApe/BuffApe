import type { Ctx, PurposeDef } from '@buffcore/server';
import {
  APICallError,
  type LanguageModel,
  Output,
  stepCountIs,
  streamText,
  type TextStreamPart,
  type ToolSet,
} from 'ai';
import type { z } from 'zod';
import { type CallLog, matches, promptFor, recordFixture, type Status } from './call.ts';
import type { AiConfig, CandidateSpec, Fixture } from './config.ts';
import type { CallStep } from './entities.ts';
import { fixtureModel } from './fixture-model.ts';
import { modelFor } from './providers/index.ts';
import { cite, RESEARCH, researchTools } from './research.ts';
import { type AiTool, toolSet } from './tools.ts';

/**
 * The one tool loop of `run`, `stream` and `agent`: the model's steps on one candidate, the
 * product's tools run for real between them, at most `limits.maxSteps` steps with the last one
 * only writing, and typed output read from the last step.
 */

export interface Attempt {
  status: Status;
  error?: string;
  /** Everything the steps wrote. */
  text: string;
  /** Ended `ok`: the last step's text, or the typed output read from it. */
  output?: unknown;
  /** Any text or tool call came out: from here on the call can't start again elsewhere. */
  produced: boolean;
  steps: CallStep[];
  usage: { inputTokens: number; outputTokens: number };
  /** The model that served it, as the provider reported it. */
  servedModel?: string;
  /** The cost the runtime reported (the Claude Agent SDK does); else the row prices the tokens. */
  reportedCostMicroUsd?: number;
  /** Failed with the provider's HTTP status (e.g. 429, a rate limit). */
  httpStatus?: number;
  started: number;
}

export interface LoopOptions {
  input: unknown;
  /** The tools the model may call, by name. */
  tools?: Readonly<Record<string, AiTool>>;
  /** Values that must not appear in the input or a tool's result. */
  forbidden?: readonly string[];
  /** Stops the loop: it ends `aborted`. */
  signal?: AbortSignal;
  /** Each piece of text as it arrives. */
  onText?: (text: string) => void;
  /** Streamed calls: no text or tool call within this time ends the attempt (`timeout`). */
  firstTokenMs?: number;
}

type ToolCallLog = CallStep['toolCalls'][number];

export const DEFAULT_MAX_STEPS = 5;

export const blank = (status: Status, error?: string): Attempt => ({
  status,
  ...(error ? { error } : {}),
  text: '',
  produced: false,
  steps: [],
  usage: { inputTokens: 0, outputTokens: 0 },
  started: Date.now(),
});

/** What the attempt adds to its `ai_calls` row; `output` is the text unless the caller says. */
export const attemptLog = (
  spec: CandidateSpec,
  a: Attempt,
  fallbackUsed: boolean,
  output: unknown = a.text || undefined,
) =>
  ({
    spec,
    servedModel: a.servedModel,
    reportedCostMicroUsd: a.reportedCostMicroUsd,
    status: a.status,
    fallbackUsed,
    output,
    steps: a.steps.length > 0 ? a.steps : undefined,
    usage: a.usage,
    started: a.started,
    error: a.error,
  }) satisfies Partial<CallLog>;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A failed attempt: the error, and the provider's HTTP status when it answered with one. */
export const failed = (e: unknown): Partial<Attempt> => ({
  status: 'error',
  error: message(e),
  ...(APICallError.isInstance(e) && e.statusCode ? { httpStatus: e.statusCode } : {}),
});

/**
 * The fixture replayed as a stream (`APE_AI_MODE=fixture`): the first whose `when` fits the input
 * and whose `model`, if it names one, is the candidate's. Else the provider's model.
 */
export function modelOf(
  ctx: Ctx,
  config: AiConfig,
  purpose: PurposeDef,
  spec: CandidateSpec,
  input: unknown,
): LanguageModel | undefined {
  if (ctx.app.env.APE_AI_MODE === 'fixture') {
    const fixture = (config.fixtures?.[purpose.key] ?? []).find(
      (f) => matches(f.when, input) && (!f.model || f.model === spec.model),
    );
    return fixture && fixtureModel(fixture, spec.model);
  }
  if (ctx.app.env.APE_ENV === 'test' && !ctx.app.env.APE_ALLOW_LIVE_AI) {
    throw new Error('Live AI in a test process needs APE_ALLOW_LIVE_AI=1');
  }
  return modelFor(ctx.app.env, spec);
}

/** One signal for the caller's stop, the time limit and the first-token limit. */
export function limitsOf(
  spec: CandidateSpec,
  options: LoopOptions,
): { signal: AbortSignal; firstToken: () => void; done: () => void } {
  const { signal, firstTokenMs } = options;
  const stop = new AbortController();
  const { timeoutMs } = spec.limits;
  const total = setTimeout(() => stop.abort(`over ${timeoutMs} ms`), timeoutMs);
  const first = firstTokenMs
    ? setTimeout(() => stop.abort(`no first token within ${firstTokenMs} ms`), firstTokenMs)
    : undefined;
  const callerStop = () => stop.abort('aborted');
  if (signal?.aborted) callerStop();
  signal?.addEventListener('abort', callerStop, { once: true });
  return {
    signal: stop.signal,
    firstToken: () => clearTimeout(first),
    done: () => {
      clearTimeout(total);
      clearTimeout(first);
      signal?.removeEventListener('abort', callerStop);
    },
  };
}

/** Adds one part of the AI SDK's stream to the attempt's text, steps and usage. */
export function record(
  attempt: Attempt,
  part: TextStreamPart<ToolSet>,
  calls: Map<string, ToolCallLog>,
  onText: LoopOptions['onText'],
): void {
  const step = attempt.steps.at(-1);
  if (part.type === 'start-step') attempt.steps.push({ text: '', toolCalls: [] });
  else if (part.type === 'text-delta') {
    attempt.text += part.text;
    if (step) step.text += part.text;
    onText?.(part.text);
  } else if (part.type === 'tool-call') {
    const call = { tool: part.toolName, input: part.input };
    step?.toolCalls.push(call);
    calls.set(part.toolCallId, call);
  } else if (part.type === 'tool-result') {
    const call = calls.get(part.toolCallId);
    if (call) call.output = part.output;
  } else if (part.type === 'tool-error') {
    const call = calls.get(part.toolCallId);
    if (call) call.error = message(part.error);
  } else if (part.type === 'finish-step') {
    attempt.servedModel = part.response.modelId;
    attempt.usage.inputTokens += part.usage.inputTokens ?? 0;
    attempt.usage.outputTokens += part.usage.outputTokens ?? 0;
  } else if (part.type === 'source') {
    cite(step, part);
  } else if (part.type === 'error') {
    Object.assign(attempt, failed(part.error));
  }
}

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** The answer is the last step's text; with an output schema, the typed value read from it. */
function readOutput(attempt: Attempt, schema: z.ZodType | undefined): void {
  if (attempt.status !== 'ok') return;
  const last = attempt.steps.at(-1)?.text ?? '';
  if (!schema) {
    attempt.output = last;
    return;
  }
  const parsed = schema.safeParse(parseJson(last));
  if (parsed.success) attempt.output = parsed.data;
  else
    Object.assign(attempt, { status: 'check_failed', error: 'output does not match the schema' });
}

/** `APE_AI_MODE=record`: the answer, each step's tool calls and the cited pages, as a fixture replays them. */
export function recorded(purpose: PurposeDef, attempt: Attempt): Fixture {
  // The provider runs its own search: a replay gives its pages (`sources`), not its calls.
  const toolSteps = attempt.steps
    .map((s) =>
      s.toolCalls.filter((c) => c.tool !== RESEARCH).map(({ tool, input }) => ({ tool, input })),
    )
    .filter((calls) => calls.length > 0);
  const sources = attempt.steps.flatMap((s) => s.sources ?? []);
  return {
    output: purpose.output ? attempt.output : attempt.text,
    ...(sources.length > 0 ? { sources } : {}),
    ...(toolSteps.length === 1 ? { toolCalls: toolSteps[0] } : {}),
    ...(toolSteps.length > 1 ? { toolSteps } : {}),
    usage: attempt.usage,
  };
}

/** Runs the tool loop on one candidate. A model failure never throws: the attempt says what happened. */
export async function runLoop(
  ctx: Ctx,
  config: AiConfig,
  purpose: PurposeDef,
  spec: CandidateSpec,
  options: LoopOptions,
  locale: string,
): Promise<Attempt> {
  const model = modelOf(ctx, config, purpose, spec, options.input);
  if (!model) return blank('error', `no fixture for ${purpose.key}`);
  const attempt = blank('ok');
  const maxSteps = spec.limits.maxSteps ?? DEFAULT_MAX_STEPS;
  // The product's tools, then the provider's own web search for a `research` purpose.
  const tools = {
    ...(options.tools ? toolSet(options.tools, options.forbidden ?? []) : {}),
    ...researchTools(purpose, spec.provider),
  };
  const limits = limitsOf(spec, options);
  const halted = () =>
    Object.assign(
      attempt,
      limits.signal.reason === 'aborted'
        ? { status: 'aborted' }
        : { status: 'timeout', error: String(limits.signal.reason) },
    );
  try {
    const result = streamText({
      model,
      ...promptFor(purpose, spec, options.input, locale),
      ...(Object.keys(tools).length > 0 ? { tools } : {}),
      ...(purpose.output ? { output: Output.object({ schema: purpose.output }) } : {}),
      stopWhen: stepCountIs(maxSteps),
      // The last step may only write, so the loop always ends in words (or the typed output).
      prepareStep: ({ stepNumber }) =>
        stepNumber === maxSteps - 1 ? { toolChoice: 'none' } : undefined,
      maxOutputTokens: spec.limits.maxOutputTokens,
      ...(spec.limits.reasoning ? { reasoning: spec.limits.reasoning } : {}),
      abortSignal: limits.signal,
      maxRetries: 0,
      onError: () => {},
    });
    const calls = new Map<string, ToolCallLog>();
    for await (const part of result.fullStream) {
      if (part.type === 'text-delta' || part.type === 'tool-call') {
        attempt.produced = true;
        limits.firstToken();
      }
      if (part.type === 'abort') halted();
      else record(attempt, part, calls, options.onText);
    }
  } catch (e) {
    if (limits.signal.aborted) halted();
    else Object.assign(attempt, failed(e));
  } finally {
    limits.done();
  }
  readOutput(attempt, purpose.output);
  if (attempt.status === 'ok' && ctx.app.env.APE_AI_MODE === 'record') {
    await recordFixture(purpose.key, recorded(purpose, attempt));
  }
  return attempt;
}
