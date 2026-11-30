import type { App, Ctx, PurposeDef } from '@buffcore/server';
import {
  type AiConfig,
  type Candidate,
  type Choose,
  candidateProblems,
  type ProfileSpec,
} from './config.ts';
import type { Attempt } from './loop.ts';
import { type CatalogModel, catalogPrices, MODELS, type ModelSupport } from './models.ts';

/**
 * Which of a profile's candidates a call tries, and in what order. A candidate is skipped when it
 * can't run here (its class, its credentials: `candidateProblems`), can't do what the call needs
 * (by the model catalog) or is resting after a rate limit or a server error. The others are
 * ordered by the profile's `choose`; ties, and candidates without a price or a logged time, keep
 * the person's order.
 */

/** How long a candidate rests after a rate limit or a server error: no call tries it until then. */
export const REST_MS = 60_000;

/** Per app, so per process and in memory: each resting candidate and when it may run again. */
const restingUntil = new WeakMap<App, Map<string, number>>();

const keyOf = (c: { provider: string; model: string }) => `${c.provider}:${c.model}`;

const isResting = (app: App, c: Candidate) =>
  (restingUntil.get(app)?.get(keyOf(c)) ?? 0) > Date.now();

/**
 * After a failed attempt, the candidate rests for `REST_MS` in this process: after a rate limit
 * (HTTP 429) always; after a server error (5xx) only while another of the call's candidates can
 * still run, so one passing error never leaves a purpose with none.
 */
export function restAfter(
  app: App,
  attempt: Attempt,
  candidate: Candidate,
  candidates: readonly Candidate[],
): void {
  const status = attempt.httpStatus ?? 0;
  const another = candidates.some((c) => c !== candidate && !isResting(app, c));
  if (status !== 429 && !(status >= 500 && another)) return;
  const until = restingUntil.get(app) ?? new Map<string, number>();
  restingUntil.set(app, until);
  until.set(keyOf(candidate), Date.now() + REST_MS);
}

const CAN: Record<ModelSupport, string> = {
  tools: 'call tools',
  output: 'write typed output',
  search: 'search the web',
};

/** What a call needs of its model: tools when it passes any, typed output, web search. */
export function needsOf(
  purpose: PurposeDef,
  tools: Readonly<Record<string, unknown>> | undefined,
): ModelSupport[] {
  const needs: ModelSupport[] = [];
  if (tools && Object.keys(tools).length > 0) needs.push('tools');
  if (purpose.output) needs.push('output');
  if (purpose.research) needs.push('search');
  return needs;
}

/** What the candidate can't do of what the call needs. A model the catalog doesn't list is trusted. */
export function lacks(
  candidate: Candidate,
  needs: readonly ModelSupport[],
  catalog: readonly CatalogModel[] = MODELS,
): ModelSupport[] {
  const known = catalog.find(
    (m) => m.provider === candidate.provider && m.model === candidate.model,
  );
  return known ? needs.filter((need) => !known.supports.includes(need)) : [];
}

/** Why the call skips this candidate (and whether only because it rests), or nothing. */
function skipped(
  ctx: Ctx,
  config: AiConfig,
  purpose: PurposeDef,
  c: Candidate,
  needs: ModelSupport[],
) {
  const problems = candidateProblems(ctx.app, config, purpose, c);
  if (problems.length > 0) return { reason: problems.join('; '), resting: false };
  const missing = lacks(c, needs);
  if (missing.length > 0) {
    return {
      reason: `${c.model} can't ${missing.map((n) => CAN[n]).join(' or ')}`,
      resting: false,
    };
  }
  if (isResting(ctx.app, c)) {
    return { reason: `${c.model} is resting after a rate limit or a server error`, resting: true };
  }
  return undefined;
}

/**
 * Each candidate's price for the purpose's mean call: the product's price, else the catalog's,
 * times the mean tokens of its ok calls over 7 days (as many in as out before any). No price: last.
 */
async function prices(ctx: Ctx, config: AiConfig, purpose: string) {
  const [mean] = await ctx.app.orm.em.fork().execute<{ tin: number | null; tout: number | null }[]>(
    `select avg(tokens_in)::float8 as tin, avg(tokens_out)::float8 as tout from ai_calls
      where purpose = ? and status = 'ok' and at >= now() - interval '7 days'`,
    [purpose],
  );
  const tokensIn = Number(mean?.tin ?? 1);
  const tokensOut = Number(mean?.tout ?? 1);
  return (c: Candidate) => {
    const price = config.prices?.[c.model] ?? catalogPrices(c.provider, c.model);
    return price ? tokensIn * price.input + tokensOut * price.output : Number.POSITIVE_INFINITY;
  };
}

/** The median time of each model's ok calls for the purpose over 24 hours. None: last. */
async function times(ctx: Ctx, purpose: string) {
  const rows = await ctx.app.orm.em
    .fork()
    .execute<{ provider: string; model: string; p50: number }[]>(
      `select provider, model, percentile_cont(0.5) within group (order by latency_ms) as p50
        from ai_calls where purpose = ? and status = 'ok' and at >= now() - interval '24 hours'
        group by provider, model`,
      [purpose],
    );
  const p50 = new Map(rows.map((r) => [keyOf(r), Number(r.p50)]));
  return (c: Candidate) => p50.get(keyOf(c)) ?? Number.POSITIVE_INFINITY;
}

/** The candidates in the order `choose` gives, lowest first; ties keep the person's order. */
async function ordered(
  ctx: Ctx,
  config: AiConfig,
  purpose: string,
  choose: Choose,
  candidates: Candidate[],
): Promise<Candidate[]> {
  if (choose === 'listed' || candidates.length < 2) return candidates;
  const score =
    choose === 'cheapest' ? await prices(ctx, config, purpose) : await times(ctx, purpose);
  return candidates
    .map((c) => ({ c, s: score(c) }))
    .sort((a, b) => (a.s === b.s ? 0 : a.s < b.s ? -1 : 1))
    .map(({ c }) => c);
}

export interface Choice {
  /** The candidates to try, in order; empty when none can run. */
  candidates: Candidate[];
  /** Why each skipped candidate was skipped. */
  skipped: string[];
  /** One was skipped only because it rests: with none left, the call fails (`error`), not `refused`. */
  resting: boolean;
}

/** The candidates this call tries: those that can run here and do what it needs, in the profile's order. */
export async function choose(
  ctx: Ctx,
  config: AiConfig,
  purpose: PurposeDef,
  profile: ProfileSpec,
  needs: ModelSupport[],
): Promise<Choice> {
  const reasons: string[] = [];
  let resting = false;
  const runnable = profile.candidates.filter((c) => {
    const skip = skipped(ctx, config, purpose, c, needs);
    if (skip) reasons.push(skip.reason);
    resting ||= skip?.resting === true;
    return !skip;
  });
  const choice = profile.choose ?? 'listed';
  const candidates = await ordered(ctx, config, purpose.key, choice, runnable);
  return { candidates, skipped: [...new Set(reasons)], resting };
}
