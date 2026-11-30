import { GATEWAY_KEY_REF, GATEWAY_PURPOSE } from '@buffcore/contracts/gateway';
import type { AppError, Ctx, PurposeDef } from '@buffcore/server';
import type { ModelSupport } from '../ai/index.ts';
import {
  type AiConfig,
  type Attempt,
  aiConfig,
  attemptLog,
  blank,
  type CandidateSpec,
  capState,
  choose,
  findPurpose,
  handsOver,
  keepCapAlert,
  logCall,
  onCandidate,
  type ProfileSpec,
  restAfter,
  runStep,
  type StepAttempt,
  type StepPiece,
} from '../ai/index.ts';
import { isOff } from '../ops/index.ts';
import { type GatewayLimits, gatewayLimits } from './config.ts';
import {
  dailyCap,
  modelFailed,
  modelNotAllowed,
  modelNotFound,
  modelResting,
  switchedOff,
} from './errors.ts';
import type { Prepared } from './messages.ts';
import { catalogModel, nameOf } from './models.ts';

/**
 * One gateway call, as the purpose `ai.gateway`: the purpose's kill switch and the gateway's daily
 * cap first; then the models the request names, in its order, each filtered as a profile's
 * candidates are (`ai/choose.ts`: cleared for the class, credentials set, able to do what the
 * request asks, not resting). A model that fails before any output hands over to the next; after
 * output nothing replaces it (`handsOver`). Each attempt, and each refusal, is one `ai_calls` row
 * naming the key (`refs.gatewayKey`). Refusals and failures before any output throw, in OpenAI's
 * shape; the caller handles the rest.
 */

export interface GatewayCall extends Prepared {
  keyId: string;
  /** The caller went away: the model stops, and the row says `aborted`. */
  signal: AbortSignal;
  /** Each piece of the answer as it arrives, with the model answering. */
  onPiece(piece: StepPiece, model: string): void;
}

export interface Answered {
  /** The answering model's attempt: `ok`, `aborted`, or failed after output. */
  attempt: StepAttempt;
  /** The model that answered, as the catalog names it. */
  model: string;
}

/** Stopped before any model runs: the row's attempt and the refusal. */
type Stop = { attempt: Attempt; error: AppError };

async function stopped(
  ctx: Ctx,
  config: AiConfig,
  purpose: PurposeDef,
  limits: GatewayLimits,
): Promise<Stop | undefined> {
  if (await isOff(ctx, purpose.key)) return { attempt: blank('killed'), error: switchedOff() };
  if (!config.classes[purpose.class]) {
    const reasons = `purpose class "${purpose.class}" is not configured`;
    return { attempt: blank('refused', reasons), error: modelNotAllowed({ reasons }) };
  }
  const cap = limits.dailyCapMicroUsd;
  if (cap === undefined) return undefined;
  const state = await capState(ctx, purpose.key);
  await keepCapAlert(ctx, purpose.key, cap, state);
  return state.spent >= cap ? { attempt: blank('capped'), error: dailyCap() } : undefined;
}

/** The named models as candidates; a name outside the catalog is not found. */
function candidatesOf(models: readonly string[]): ProfileSpec['candidates'] {
  return models.map((name, i) => {
    const found = catalogModel(name);
    if (!found) throw modelNotFound({ model: name, param: i === 0 ? 'model' : 'models' });
    return found;
  }) as unknown as ProfileSpec['candidates'];
}

/** What the request asks of a model beyond writing text. */
const needsOf = ({ step }: Prepared): ModelSupport[] => [
  ...(step.tools ? (['tools'] as const) : []),
  ...(step.json ? (['output'] as const) : []),
];

export async function callGateway(ctx: Ctx, call: GatewayCall): Promise<Answered> {
  const purpose = findPurpose(ctx, GATEWAY_PURPOSE);
  const config = aiConfig(ctx.app);
  const limits = gatewayLimits(ctx.app);
  const candidates = candidatesOf(call.models);
  // The request's models as a profile's candidates, on the gateway's limits.
  const { maxOutputTokens, timeoutMs } = limits;
  const profile: ProfileSpec = {
    ...{ runtime: 'direct', candidates, choose: 'listed', instructions: '' },
    limits: { maxOutputTokens, timeoutMs },
  };
  const log = (spec: CandidateSpec, attempt: Attempt, fallbackUsed: boolean) =>
    logCall(ctx, config, {
      ...{ purpose: purpose.key, version: 0, locale: ctx.locale, input: call.input },
      ...attemptLog(spec, attempt, fallbackUsed),
      refs: { [GATEWAY_KEY_REF]: call.keyId },
    });

  const first = onCandidate(profile, candidates[0]);
  const stop = await stopped(ctx, config, purpose, limits);
  if (stop) {
    await log(first, stop.attempt, false);
    throw stop.error;
  }
  const choice = await choose(ctx, config, purpose, profile, needsOf(call));
  if (choice.candidates.length === 0) {
    const reasons = choice.skipped.join('; ');
    await log(first, blank(choice.resting ? 'error' : 'refused', reasons), false);
    throw choice.resting ? modelResting() : modelNotAllowed({ reasons, param: 'model' });
  }
  for (const [i, candidate] of choice.candidates.entries()) {
    const spec = onCandidate(profile, candidate);
    const model = nameOf(candidate);
    const step = { ...call.step, signal: call.signal };
    const attempt = await runStep(ctx, config, purpose, spec, step, call.input, (piece) =>
      call.onPiece(piece, model),
    );
    restAfter(ctx.app, attempt, candidate, choice.candidates);
    const last = i === choice.candidates.length - 1;
    await log(spec, attempt, !last && handsOver(attempt));
    if (!last && handsOver(attempt)) continue;
    if (handsOver(attempt)) throw modelFailed({ reason: attempt.error ?? attempt.status });
    return { attempt, model };
  }
  throw new Error('unreachable: a call with candidates answers or throws');
}
