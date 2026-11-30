import { productionSetup } from '@buffcore/config';
import type { App, ModuleManifest, PurposeDef } from '@buffcore/server';
import { findProvider, missingCredentials, type Provider } from './providers/index.ts';
import { type Runtime, runtimeProblem } from './runtimes.ts';

export { type CatalogModel, MODELS, type ModelSupport } from './models.ts';
export { PROVIDERS, type Provider } from './providers/index.ts';

/** A model a profile may run: its provider and an exact, pinned model (no "latest" aliases). */
export interface Candidate {
  provider: Provider;
  model: string;
}

/**
 * The order a profile tries its candidates in (`choose.ts`): `listed` is the person's order
 * (quality); `cheapest` orders them by price times the purpose's mean tokens over 7 days;
 * `fastest` by the median time of each model's ok calls for the purpose over 24 hours.
 */
export type Choose = 'listed' | 'cheapest' | 'fastest';

/** A profile lists at most this many candidates. */
export const MAX_CANDIDATES = 3;

export interface ProfileSpec {
  runtime: Runtime;
  /**
   * One to three models, in the person's order. Those that can run here are tried in the order
   * `choose` gives; one that fails before any output hands over to the next. Runtime,
   * instructions and limits are shared.
   */
  candidates:
    | readonly [Candidate]
    | readonly [Candidate, Candidate]
    | readonly [Candidate, Candidate, Candidate];
  /** How one is chosen; `listed` when unset. */
  choose?: Choose;
  /** Which version of the purpose's instructions. */
  instructions: string;
  limits: {
    maxOutputTokens: number;
    timeoutMs: number;
    dailyCapMicroUsd?: number;
    /**
     * How much the model thinks before answering; thinking counts toward `maxOutputTokens`.
     * Unset: the provider's default (e.g. Gemini 3 thinks by default).
     */
    reasoning?: 'none' | 'minimal' | 'low' | 'medium' | 'high';
    /** Streamed calls: no first token in this time → the next candidate, then the product's fallback. */
    firstTokenMs?: number;
    /** Calls with tools and agents: model steps in the tool loop (default 5); the last step can only write. */
    maxSteps?: number;
  };
}

/** What one attempt runs: a candidate model with its profile's runtime, instructions and limits. */
export type CandidateSpec = Candidate & Pick<ProfileSpec, 'runtime' | 'instructions' | 'limits'>;

/** The profile's settings on one of its candidates. */
export const onCandidate = (profile: ProfileSpec, candidate: Candidate): CandidateSpec => ({
  runtime: profile.runtime,
  provider: candidate.provider,
  model: candidate.model,
  instructions: profile.instructions,
  limits: profile.limits,
});

/** A recorded answer for tests and development: optionally only for inputs matching `when`. */
export interface Fixture {
  when?: Record<string, unknown>;
  /** The answer, written by the last step: text word by word, typed output as JSON. */
  output: unknown;
  /** Calls with tools: the tool calls the model makes first, in one step. The tools run for real. */
  toolCalls?: readonly { tool: string; input: unknown }[];
  /** A loop of several steps (agents): each step's tool calls in turn, instead of `toolCalls`. */
  toolSteps?: readonly (readonly { tool: string; input: unknown }[])[];
  usage?: { inputTokens: number; outputTokens: number };
  /** A `research` purpose: the pages the answer cites, as its provider's search reports them. */
  sources?: readonly { url: string; title?: string }[];
  /** Only for the candidate with this model, so a profile's hand-over can be tested without keys. */
  model?: string;
  /**
   * Fail before any output instead of answering, so the next candidate takes over: `error` (a
   * failure such as a dropped connection), `timeout` (no answer until the call's time limit) or
   * `rate_limited` (HTTP 429: the candidate rests 60 s).
   */
  fails?: 'error' | 'timeout' | 'rate_limited';
}

/**
 * A case in a purpose's test set: the input a replay comparison runs, and what each tool the
 * model calls answers (a replay never runs a real tool).
 */
export interface AiTestCase {
  input: unknown;
  tools?: readonly { tool: string; input: unknown; output: unknown }[];
}

/**
 * What a product supplies (AI_GATEWAY.md): purpose classes with the providers cleared for each,
 * starting profiles, prices, fixtures and payload retention.
 */
export interface AiConfig {
  /**
   * Class → providers cleared for it (a reviewed code change, never a click).
   * `developmentProviders` are allowed only outside production and staging, for building with synthetic
   * data before a provider is cleared (e.g. a tutoring app's child-facing class, D1).
   */
  classes: Record<
    string,
    {
      providers: readonly Provider[];
      developmentProviders?: readonly Provider[];
      description?: string;
      /**
       * Its calls carry a person's data (de-identified, e.g. a child's turns): an operator who
       * opens one in AI › Calls is recorded in the audit log.
       */
      personal?: boolean;
      /**
       * The sensitive kinds its purposes may receive (e.g. `contact`); none by default. An agent
       * gets only the actions whose `carries` are all here (`actionTools` in `automation`).
       */
      receives?: readonly string[];
    }
  >;
  /** Saved as version 1 the first time a purpose runs. */
  profiles: Record<string, ProfileSpec>;
  /**
   * USD per million tokens, per model: the cost is computed when the row is written. A model the
   * product doesn't price costs what BuffCore's catalog says (`MODELS`).
   */
  prices?: Record<string, { input: number; output: number }>;
  fixtures?: Record<string, readonly Fixture[]>;
  /** Days before call payloads are deleted. */
  payloadDays?: number;
  /**
   * Purpose → language → cases a replay comparison runs instead of logged calls (the only source
   * for a `personal` class).
   */
  testSets?: Record<string, Record<string, readonly AiTestCase[]>>;
}

/**
 * Why this candidate can't run for the purpose here: its class (development providers only outside
 * production), its pinned model, its provider and its credentials. A call skips it (`choose.ts`).
 */
export function candidateProblems(
  app: App,
  config: AiConfig,
  purpose: PurposeDef,
  { provider: key, model }: Candidate,
): string[] {
  const cls = config.classes[purpose.class];
  const problems: string[] = [];
  if (cls && !cls.providers.includes(key)) {
    if (!cls.developmentProviders?.includes(key)) {
      problems.push(`${key} is not cleared for the "${purpose.class}" class`);
    } else if (productionSetup(app.env.APE_ENV)) {
      problems.push(
        `${key} is allowed for the "${purpose.class}" class only outside production and staging`,
      );
    }
  }
  if (!model || /latest/i.test(model)) {
    problems.push(`pin an exact model; "latest" aliases are not allowed ("${model}")`);
  }
  const provider = findProvider(key);
  if (!provider) problems.push(`the ${key} provider is not built yet`);
  else if (app.env.APE_AI_MODE !== 'fixture') {
    // Fixtures answer without the provider; a live call needs its credentials.
    const missing = missingCredentials(app.env, provider);
    if (missing) problems.push(missing);
  }
  return problems;
}

/**
 * Why the profile's shared settings can't run for this purpose: its class, how many candidates,
 * the runtime, the instructions version. Any of these refuses every call.
 */
export function settingProblems(
  config: AiConfig,
  purpose: PurposeDef,
  profile: ProfileSpec,
): string[] {
  const problems: string[] = [];
  if (!config.classes[purpose.class]) {
    problems.push(`purpose class "${purpose.class}" is not configured`);
  }
  const { candidates } = profile;
  if (candidates.length < 1 || candidates.length > MAX_CANDIDATES) {
    problems.push(`list one to ${MAX_CANDIDATES} candidate models`);
  }
  const runtime = runtimeProblem(
    purpose,
    profile.runtime,
    candidates.map((c) => c.provider),
  );
  if (runtime) problems.push(runtime);
  if (!purpose.instructions?.[profile.instructions]) {
    problems.push(`instructions version "${profile.instructions}" is not in the code`);
  }
  return problems;
}

/**
 * Why a profile can't be published for this purpose; empty when it can. Its candidates are
 * reviewed as a whole: one that can't run here refuses the profile (a call skips it and runs the
 * others).
 */
export function profileProblems(
  app: App,
  config: AiConfig,
  purpose: PurposeDef,
  profile: ProfileSpec,
): string[] {
  const problems = settingProblems(config, purpose, profile);
  problems.push(...profile.candidates.flatMap((c) => candidateProblems(app, config, purpose, c)));
  return [...new Set(problems)];
}

const configs = new WeakMap<ModuleManifest, AiConfig>();

export function setAiConfig(manifest: ModuleManifest, config: AiConfig): void {
  configs.set(manifest, config);
}

/** The product's AI configuration; throws when the `ai` feature is off. */
export function aiConfig(app: App): AiConfig {
  const manifest = app.modules.find((m) => m.key === 'ai');
  const config = manifest && configs.get(manifest);
  if (!config) throw new Error('The ai feature is not turned on');
  return config;
}
