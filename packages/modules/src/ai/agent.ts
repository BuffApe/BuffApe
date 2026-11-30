import type { Ctx } from '@buffcore/server';
import { findPurpose } from './call.ts';
import { aiConfig } from './config.ts';
import { type RunOptions, type RunResult, runPurpose } from './run.ts';

export interface AgentOptions extends RunOptions {
  /** Stops the run (e.g. its job was cancelled): it ends `aborted`. */
  signal?: AbortSignal;
}

/**
 * Run an agent purpose, in a job on the worker:
 * `await ai.agent(ctx, { purpose: 'content.qa', input, tools, refs: { run: runId }, signal })`.
 * The model works in steps, the product's tools running for real between them (at most
 * `limits.maxSteps`, the last one only writing), and ends with its answer, typed when the purpose
 * has an output schema. Its candidates take turns as for any call (`attempt.ts`), one `ai_calls`
 * row per attempt with every step, tool call and the cost. Not ok: the purpose's fallback answers,
 * or `AiUnavailable` is thrown. In a request it throws: a product starts an agent by enqueueing
 * its own job.
 */
export async function agent<T = unknown>(ctx: Ctx, options: AgentOptions): Promise<RunResult<T>> {
  const purpose = findPurpose(ctx, options.purpose);
  if (purpose.kind !== 'agent') {
    throw new Error(`"${purpose.key}" is a call: use ai.run() or ai.stream()`);
  }
  if (!ctx.job) {
    throw new Error(`The agent "${purpose.key}" runs only in a job: enqueue a job that runs it`);
  }
  return runPurpose<T>(ctx, aiConfig(ctx.app), purpose, options);
}
