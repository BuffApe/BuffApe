import type { Ctx } from '@buffcore/server';
import { attemptCall } from './attempt.ts';
import { AiUnavailable, type Status } from './call.ts';
import type { AiConfig } from './config.ts';
import { findCall, type RunOptions } from './run.ts';

export interface StreamOptions extends RunOptions {
  /** Each piece of text as it arrives; also the product's fallback text when it answers. */
  onText?: (text: string) => void;
  /** Stops the call (e.g. the person interrupted): it ends `aborted` and logs the text produced. */
  signal?: AbortSignal;
}

export interface StreamResult {
  /** Everything passed to `onText`. */
  text: string;
  status: Status;
  fallbackUsed: boolean;
  callId: string;
}

/**
 * A streamed `call` with a tool loop: `ai.stream(ctx, { purpose, input, tools, onText, signal })`.
 * Its candidates take turns as `attemptCall` says: one that fails, or sends nothing within
 * `limits.firstTokenMs`, before its first token hands over to the next; with none left, the
 * product's fallback answers through `onText`. After text has gone out, a failure ends the call
 * with its status. One `ai_calls` row per attempt, with its steps, tool calls and cost.
 */
export async function streamAi(
  ctx: Ctx,
  config: AiConfig,
  options: StreamOptions,
): Promise<StreamResult> {
  const purpose = findCall(ctx, options.purpose);
  if (purpose.output) throw new Error(`"${purpose.key}" has structured output: call it with run()`);
  const { attempt, log } = await attemptCall(ctx, config, { purpose, options, streamed: true });
  if (attempt.status === 'ok' && purpose.check) {
    const reason = purpose.check(attempt.text);
    if (reason) Object.assign(attempt, { status: 'check_failed', error: reason });
  }

  const silent = attempt.status !== 'ok' && attempt.status !== 'aborted' && attempt.text === '';
  const callId = await log(silent && Boolean(purpose.fallback));
  if (silent && purpose.fallback) {
    const text = purpose.fallback(options.input);
    if (typeof text !== 'string') throw new Error(`The fallback of "${purpose.key}" must be text`);
    options.onText?.(text);
    return { text, status: attempt.status, fallbackUsed: true, callId };
  }
  if (silent) {
    const reason = attempt.error ? ` (${attempt.error})` : '';
    throw new AiUnavailable(`${purpose.key}: ${attempt.status}${reason}`);
  }
  return { text: attempt.text, status: attempt.status, fallbackUsed: false, callId };
}
