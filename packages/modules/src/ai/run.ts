import type { Ctx, PurposeDef } from '@buffcore/server';
import { attemptCall } from './attempt.ts';
import { AiUnavailable, findPurpose, type Status } from './call.ts';
import type { AiConfig, ProfileSpec } from './config.ts';
import type { AiTool } from './tools.ts';

export interface RunOptions {
  purpose: string;
  /** Small, typed, de-identified. Names go in as `{name}` placeholders. */
  input: unknown;
  /** The target language; defaults to the request's. */
  locale?: string;
  /** Values that must not appear in the input, e.g. the person's stored name. */
  forbidden?: readonly string[];
  /** The person the call is about, stored only as a pseudonymous reference. */
  personId?: string;
  refs?: Record<string, string>;
  /** The tools the model may call, by name. A call with tools logs its steps. */
  tools?: Readonly<Record<string, AiTool>>;
  /** Evals only: run on this profile instead (needs `APE_ALLOW_LIVE_AI=1`; logged as version 0). */
  profile?: ProfileSpec;
}

export interface RunResult<T = unknown> {
  output: T;
  status: Status;
  fallbackUsed: boolean;
  callId: string;
}

/** The purpose a call runs. An agent runs only through `ai.agent()`, in a job. */
export function findCall(ctx: Ctx, key: string): PurposeDef {
  const purpose = findPurpose(ctx, key);
  if (purpose.kind === 'agent') {
    throw new Error(`"${key}" is an agent: run it with ai.agent() in a job`);
  }
  return purpose;
}

/**
 * Every AI call goes through here: by purpose, never by provider. One row in `ai_calls` per
 * attempt, failures too; when AI can't answer or the purpose's kill switch is off (`killed`), the
 * purpose's fallback does, or `AiUnavailable` is thrown.
 */
export async function runAi<T = unknown>(
  ctx: Ctx,
  config: AiConfig,
  options: RunOptions,
): Promise<RunResult<T>> {
  return runPurpose<T>(ctx, config, findCall(ctx, options.purpose), options);
}

/**
 * A call or an agent run through the tool loop to its answer (typed when the purpose has an
 * output schema), which must pass the purpose's check. Its candidates take turns as `attemptCall`
 * says. One `ai_calls` row per attempt, with the steps when it had tools or is an agent.
 */
export async function runPurpose<T>(
  ctx: Ctx,
  config: AiConfig,
  purpose: PurposeDef,
  options: RunOptions & { signal?: AbortSignal },
): Promise<RunResult<T>> {
  const { attempt, log } = await attemptCall(ctx, config, { purpose, options, streamed: false });
  if (attempt.status === 'ok' && purpose.check) {
    const reason = purpose.check(attempt.output);
    if (reason) Object.assign(attempt, { status: 'check_failed', error: reason });
  }

  const { status, error } = attempt;
  const fallbackUsed = status !== 'ok' && Boolean(purpose.fallback);
  const callId = await log(fallbackUsed, attempt.output ?? (attempt.text || undefined));
  if (status === 'ok') return { output: attempt.output as T, status, fallbackUsed: false, callId };
  if (purpose.fallback)
    return { output: purpose.fallback(options.input) as T, status, fallbackUsed: true, callId };
  throw new AiUnavailable(`${purpose.key}: ${status}${error ? ` (${error})` : ''}`);
}
