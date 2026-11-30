import type { Ctx, PurposeDef } from '@buffcore/server';
import { isOff } from '../ops/index.ts';
import { checkInput, logCall } from './call.ts';
import { capState, keepCapAlert } from './cap-alert.ts';
import { choose, needsOf, restAfter } from './choose.ts';
import {
  type AiConfig,
  type CandidateSpec,
  onCandidate,
  type ProfileSpec,
  settingProblems,
} from './config.ts';
import { type Attempt, attemptLog, blank, type LoopOptions, runLoop } from './loop.ts';
import { profileFor } from './profiles.ts';
import type { RunOptions } from './run.ts';
import { runClaudeAgent } from './runtimes/claude-agent.ts';

/**
 * Where every call starts and which candidate answers it: one path for `run`, `stream` and
 * `agent`. The input check, the published profile, the stops (switched off, refused, capped), the
 * candidates `choose` gives, and the hand-over: a candidate that fails (`error`, `timeout`) before
 * any output hands over to the next, its row saying `fallbackUsed`. After output (text or a tool
 * call) nothing replaces it. A rate limit, or a server error while another candidate can run, rests
 * the candidate for 60 s (`restAfter`).
 */

export interface Call {
  purpose: PurposeDef;
  options: RunOptions & LoopOptions;
  /** Streamed calls: each candidate has the profile's first-token limit, and the row its steps. */
  streamed: boolean;
}

export interface Ended {
  /** The attempt that ends the call: the last candidate's, or a stop's when no model ran. */
  attempt: Attempt;
  /** Writes its `ai_calls` row: whether the product's fallback answers, and the output to keep. */
  log(fallbackUsed: boolean, output?: unknown): Promise<string>;
}

/**
 * Switched off, refused or over the daily cap (checked in that order): no model runs. The cap check
 * also keeps the purpose's cap alert in step (`cap-alert.ts`).
 */
async function stopped(
  ctx: Ctx,
  config: AiConfig,
  purpose: PurposeDef,
  profile: ProfileSpec,
): Promise<Attempt | undefined> {
  if (await isOff(ctx, purpose.key)) return blank('killed');
  const problems = settingProblems(config, purpose, profile);
  if (problems.length > 0) return blank('refused', problems.join('; '));
  const cap = profile.limits.dailyCapMicroUsd;
  if (cap === undefined) return undefined;
  const state = await capState(ctx, purpose.key);
  await keepCapAlert(ctx, purpose.key, cap, state);
  return state.spent >= cap ? blank('capped') : undefined;
}

/**
 * One candidate's attempt on its runtime: the shared tool loop, or the Claude Agent SDK for a
 * `claude-agent` profile. A fixture replays through the shared loop on every runtime, so no Agent
 * SDK starts in tests.
 */
function attemptOn(ctx: Ctx, config: AiConfig, call: Call, spec: CandidateSpec, locale: string) {
  const firstTokenMs = call.streamed ? spec.limits.firstTokenMs : undefined;
  const options = { ...call.options, firstTokenMs };
  return spec.runtime === 'claude-agent' && ctx.app.env.APE_AI_MODE !== 'fixture'
    ? runClaudeAgent(ctx, call.purpose, spec, options, locale)
    : runLoop(ctx, config, call.purpose, spec, options, locale);
}

/** A failure before any output: the next candidate may take the call. */
export const handsOver = (a: Attempt) =>
  (a.status === 'error' || a.status === 'timeout') && !a.produced;

/** Runs the call on its candidates in turn until one answers, fails after output, or none is left. */
export async function attemptCall(ctx: Ctx, config: AiConfig, call: Call): Promise<Ended> {
  const { purpose, options, streamed } = call;
  checkInput(options.input, options.forbidden ?? []);
  const locale = options.locale ?? ctx.locale;
  const { spec: profile, version } = await profileFor(ctx, config, purpose, options.profile);
  const withSteps =
    streamed || purpose.kind === 'agent' || options.tools !== undefined || purpose.research;
  const ended = (spec: CandidateSpec, attempt: Attempt): Ended => ({
    attempt,
    log: (fallbackUsed, output) => {
      const row = attemptLog(spec, attempt, fallbackUsed, output);
      return logCall(ctx, config, {
        ...{ purpose: purpose.key, version, locale, input: options.input },
        ...{ personId: options.personId, refs: options.refs, ...row },
        steps: withSteps ? row.steps : undefined,
      });
    },
  });

  const first = onCandidate(profile, profile.candidates[0]);
  const stop = await stopped(ctx, config, purpose, profile);
  if (stop) return ended(first, stop);
  const choice = await choose(ctx, config, purpose, profile, needsOf(purpose, options.tools));
  const { candidates } = choice;
  for (const [i, candidate] of candidates.entries()) {
    const spec = onCandidate(profile, candidate);
    const attempt = await attemptOn(ctx, config, call, spec, locale);
    restAfter(ctx.app, attempt, candidate, candidates);
    if (i === candidates.length - 1 || !handsOver(attempt)) return ended(spec, attempt);
    await ended(spec, attempt).log(true);
  }
  const none = blank(choice.resting ? 'error' : 'refused', choice.skipped.join('; '));
  return ended(first, none);
}
