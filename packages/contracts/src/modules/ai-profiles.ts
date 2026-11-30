// AI › Profiles: each purpose's profile versions, its one draft, the draft's replay comparison,
// and publish and roll back (Owner). Re-exported from `@buffcore/contracts/ai`.
import { z } from 'zod';
import { ok, zId } from '../common.ts';
import { route } from '../route.ts';
// `ai.ts` re-exports this file, so its schemas are read lazily (when a value is checked).
import { AI_STATUSES, CallCheck } from './ai.ts';

const roles = ['owner'] as const;

export const PROFILE_STATES = ['draft', 'published', 'previous'] as const;
export const CHOOSE_POLICIES = ['listed', 'cheapest', 'fastest'] as const;
export const REASONING = ['none', 'minimal', 'low', 'medium', 'high'] as const;
/** What a draft changed since the published version: all but `limits` need a replay comparison. */
export const DRAFT_CHANGES = ['runtime', 'candidates', 'choose', 'instructions', 'limits'] as const;
export type DraftChange = (typeof DRAFT_CHANGES)[number];
/** Why a catalog model can't be a candidate for this purpose. */
export const CANDIDATE_PROBLEMS = [
  'not_cleared',
  'no_credentials',
  'no_tools',
  'no_search',
] as const;

/** One model a profile may run. */
export const ProfileCandidate = z.object({
  provider: z.string().min(1).max(40),
  model: z.string().min(1).max(120),
});

export const ProfileLimits = z.object({
  maxOutputTokens: z.number().int().min(1).max(200_000),
  timeoutMs: z.number().int().min(1_000).max(600_000),
  dailyCapMicroUsd: z.number().int().min(0).optional(),
  reasoning: z.enum(REASONING).optional(),
  firstTokenMs: z.number().int().min(100).max(60_000).optional(),
  maxSteps: z.number().int().min(1).max(50).optional(),
});

/** What a draft holds, and what saving one sends. */
export const ProfileSpec = z.object({
  runtime: z.string().min(1).max(40),
  candidates: z.array(ProfileCandidate).min(1).max(3),
  choose: z.enum(CHOOSE_POLICIES),
  /** Which version of the purpose's instructions (the product's code names them). */
  instructions: z.string().min(1).max(40),
  limits: ProfileLimits,
});
export type ProfileSpec = z.infer<typeof ProfileSpec>;

/** One version of a purpose's profile. */
export const ProfileVersion = ProfileSpec.extend({
  version: z.number(),
  state: z.enum(PROFILE_STATES),
  /** When it was last published (a draft: when it was started). */
  at: z.iso.datetime(),
  /** The operator ID who last published it (a draft: null); null when the product's code did. */
  by: z.string().nullable(),
});
export type ProfileVersion = z.infer<typeof ProfileVersion>;

/** A purpose's class: the providers it clears, and whether its calls carry a person's data. */
export const PurposeClass = z.object({
  key: z.string(),
  providers: z.array(z.string()),
  personal: z.boolean(),
});

const purposeFacts = { purpose: z.string(), kind: z.enum(['call', 'agent']) };

export const PurposeRow = z.object({
  ...purposeFacts,
  class: z.string(),
  personal: z.boolean(),
  /** Null only when the code gives no starting profile and none was published: its calls fail. */
  published: ProfileVersion.nullable(),
  hasDraft: z.boolean(),
});
export type PurposeRow = z.infer<typeof PurposeRow>;

export const ProfileHistory = z.object({
  ...purposeFacts,
  class: PurposeClass,
  /** Newest first: the draft, then each version by when it was last published. */
  versions: z.array(ProfileVersion),
});
export type ProfileHistory = z.infer<typeof ProfileHistory>;

/** A model of BuffCore's catalog, with its prices and what it does for this purpose. */
export const CatalogModel = ProfileCandidate.extend({
  /** USD per million tokens: the product's price for the model, else the catalog's. */
  inputUsdPerM: z.number(),
  outputUsdPerM: z.number(),
  /** p50 of its ok calls of this purpose over 24 hours; null without calls. */
  p50Ms: z.number().nullable(),
  /** A call of this purpose on it, from the purpose's mean tokens over 7 days; null without calls. */
  perCallMicroUsd: z.number().nullable(),
  problem: z.enum(CANDIDATE_PROBLEMS).optional(),
  /** Cleared for development only: allowed here, never in production. */
  developmentOnly: z.boolean().optional(),
});
export type CatalogModel = z.infer<typeof CatalogModel>;

/** Where a comparison's inputs came from: logged calls, or the product's test set in a language. */
export const ReplaySource = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('logged'), count: z.number() }),
  z.object({ kind: z.literal('testSet'), locale: z.string(), count: z.number() }),
]);

/** One side of a comparison in numbers. */
export const ReplaySide = z.object({
  version: z.number(),
  candidates: z.array(ProfileCandidate),
  choose: z.enum(CHOOSE_POLICIES),
  /** Cases answered `ok` with every check passed. */
  passed: z.number(),
  /** Cases answered but failing a check. */
  failedChecks: z.number(),
  /** Cases that ended without an answer (an error, a timeout, refused, capped, switched off). */
  errors: z.number(),
  costMicroUsd: z.number(),
  /** p50 of the answered cases' time; null before any. */
  p50Ms: z.number().nullable(),
  /** Answers taken from the log instead of run again. */
  fromLog: z.number(),
});
export type ReplaySide = z.infer<typeof ReplaySide>;

export const ReplaySummary = z.object({
  at: z.iso.datetime(),
  /** The operator ID who started it. */
  by: z.string(),
  source: ReplaySource,
  status: z.enum(['running', 'done']),
  /** Cases with both answers so far, of `source.count`. */
  done: z.number(),
  published: ReplaySide,
  draft: ReplaySide,
});
export type ReplaySummary = z.infer<typeof ReplaySummary>;

/** One side's answer to a case: the last attempt's, with every attempt's cost and time. */
export const ReplayAnswer = z.object({
  callId: zId,
  status: z.lazy(() => z.enum(AI_STATUSES)),
  output: z.unknown(),
  /** Why it isn't `ok`, as the server logged it. */
  error: z.string().nullable(),
  provider: z.string(),
  model: z.string(),
  /** The product's checks noted on the call (a logged answer's); the purpose's own check sets `status`. */
  checks: z.array(z.lazy(() => CallCheck)),
  costMicroUsd: z.number(),
  latencyMs: z.number(),
  fromLog: z.boolean(),
});

export const ReplayCase = z.object({
  id: z.string(),
  locale: z.string(),
  input: z.unknown(),
  /** Null until that side has answered. */
  published: ReplayAnswer.nullable(),
  draft: ReplayAnswer.nullable(),
});

export const ReplayComparison = ReplaySummary.extend({
  purpose: z.string(),
  /** The comparison's ID: its calls are in AI › Calls under it (`?ref=`). */
  id: zId,
  cases: z.array(ReplayCase),
});
export type ReplayComparison = z.infer<typeof ReplayComparison>;

export const ProfileDraft = z.object({
  ...purposeFacts,
  class: PurposeClass,
  published: ProfileVersion,
  draft: ProfileVersion,
  changes: z.array(z.enum(DRAFT_CHANGES)),
  /** Its replay comparison since its last change, if it has one. */
  replay: ReplaySummary.nullable(),
});
export type ProfileDraft = z.infer<typeof ProfileDraft>;

/** The draft page: the draft, the models it may choose from, and the instructions versions in code. */
export const ProfileDraftPage = z.object({
  draft: ProfileDraft,
  catalog: z.array(CatalogModel),
  instructionVersions: z.array(z.string()),
});
export type ProfileDraftPage = z.infer<typeof ProfileDraftPage>;

const params = z.object({ purpose: z.string().min(1).max(100) });

export const listAiProfiles = route({
  method: 'GET',
  path: '/v1/admin/ai/profiles',
  response: z.object({ items: z.array(PurposeRow) }),
  roles,
  name: 'list_profiles',
  description: `Every AI purpose with its class, kind, published profile version and whether a draft waits. A purpose that hasn't run yet shows its starting profile, saved as version 1.`,
  closedBecause: "An operator's console action",
});

export const getAiProfileHistory = route({
  method: 'GET',
  path: '/v1/admin/ai/profiles/:purpose',
  params,
  response: ProfileHistory,
  roles,
  name: 'get_profile_history',
  description: `A purpose's profile versions, newest first: its draft, the published one, earlier ones.`,
  closedBecause: "An operator's console action",
});

export const getAiProfileDraft = route({
  method: 'GET',
  path: '/v1/admin/ai/profiles/:purpose/draft',
  params,
  response: ProfileDraftPage,
  roles,
  name: 'get_profile_draft',
  description: `A purpose's draft beside the published version: what changed, its replay comparison, the model catalog (prices, measured time and cost for this purpose, and why a model can't be chosen) and the instructions versions in code.`,
  closedBecause: "An operator's console action",
});

export const saveAiProfileDraft = route({
  method: 'PUT',
  path: '/v1/admin/ai/profiles/:purpose/draft',
  params,
  body: ProfileSpec,
  response: ProfileDraftPage,
  roles,
  name: 'save_profile_draft',
  action: { risk: 'low' },
  description: `Write the purpose's one draft: replace it, or start one as the next version. A change clears its replay comparison.`,
  closedBecause: "An operator's console action",
});

export const discardAiProfileDraft = route({
  method: 'DELETE',
  path: '/v1/admin/ai/profiles/:purpose/draft',
  params,
  response: ok,
  roles,
  name: 'discard_profile_draft',
  action: { risk: 'low' },
  description: "Discard the purpose's draft. Its replay comparison's calls stay in the log.",
  closedBecause: "An operator's console action",
});

export const startAiProfileReplay = route({
  method: 'POST',
  path: '/v1/admin/ai/profiles/:purpose/draft/replay',
  params,
  response: ReplayComparison,
  roles,
  name: 'start_replay',
  action: { risk: 'low' },
  description: `Compare the draft with the published version on the worker: the purpose's last 20 logged inputs, or the product's test set (always, for a class carrying personal data). Tools answer from the record, never for real. The calls cost what calls cost. Starting again replaces a running comparison.`,
  closedBecause: "An operator's console action",
});

export const getAiProfileReplay = route({
  method: 'GET',
  path: '/v1/admin/ai/profiles/:purpose/draft/replay',
  params,
  response: ReplayComparison,
  roles,
  name: 'get_replay',
  description: `The draft's replay comparison, case by case: the input, then each side's answer with its checks, model, cost and time.`,
  closedBecause: "An operator's console action",
});

export const publishAiProfile = route({
  method: 'POST',
  path: '/v1/admin/ai/profiles/:purpose/publish',
  params,
  response: ProfileHistory,
  roles,
  name: 'publish_profile',
  action: { risk: 'high', alwaysHuman: true },
  description: `Publish the draft: new calls use it and the published version becomes previous. Refused when a candidate can't run for the purpose's class, or the runtime, models, choice or instructions changed without a replay comparison.`,
  closedBecause: "An operator's console action",
});

export const rollBackAiProfile = route({
  method: 'POST',
  path: '/v1/admin/ai/profiles/:purpose/roll-back',
  params,
  /** The version to publish again: the one published before the current one. */
  body: z.object({ version: z.number().int().min(1) }),
  response: ProfileHistory,
  roles,
  name: 'roll_back_profile',
  action: { risk: 'high', alwaysHuman: true },
  description: `Publish again the version published before the current one; the current one becomes previous. Refused when that is no longer the version given, or it can no longer run.`,
  closedBecause: "An operator's console action",
});
