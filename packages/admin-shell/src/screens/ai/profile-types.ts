// What AI › Profiles and AI › Usage and costs show. The screens map the routes' answers
// (`@buffcore/contracts/ai`) onto these shapes: operator IDs become names, usage becomes this month's
// groups (ProfilesMap.ts, UsageMap.ts).
import type { AiStatus } from './types.ts';

/** How a profile picks among its candidates (the person's order, the cheapest, or the fastest). */
export type ChoosePolicy = 'listed' | 'cheapest' | 'fastest';
export const CHOOSE_POLICIES = ['listed', 'cheapest', 'fastest'] as const;

/** What kind of call a purpose makes. */
export type PurposeKind = 'call' | 'stream' | 'agent';

export type Reasoning = 'none' | 'minimal' | 'low' | 'medium' | 'high';
export const REASONING = ['none', 'minimal', 'low', 'medium', 'high'] as const;

/** One model a profile may run, by provider. */
export interface Candidate {
  provider: string;
  model: string;
}

export interface ProfileLimits {
  maxOutputTokens: number;
  timeoutMs: number;
  dailyCapMicroUsd?: number;
  reasoning?: Reasoning;
  firstTokenMs?: number;
  maxSteps?: number;
}

/** A version's state: the one calls use, an earlier one, or the draft being edited. */
export type ProfileState = 'published' | 'previous' | 'draft';

/** One version of a purpose's profile. */
export interface ProfileVersion {
  version: number;
  state: ProfileState;
  candidates: readonly Candidate[];
  choose: ChoosePolicy;
  /** Which version of the purpose's instructions (the product's code names them). */
  instructions: string;
  limits: ProfileLimits;
  /** When it was published (a draft: when it was started). */
  at: string;
  /** Who published it; null when the product's code did (a starting profile). */
  by: string | null;
}

/** A purpose as AI › Profiles lists it: its class and kind, the published version and a draft. */
export interface PurposeRow {
  purpose: string;
  class: string;
  /** Its class's calls carry a person's data. */
  personal: boolean;
  kind: PurposeKind;
  /** Null when the code gives no starting profile and none was published: its calls fail. */
  published: ProfileVersion | null;
  /** A draft is waiting for this purpose. */
  hasDraft: boolean;
}

/** A purpose's class: the providers it clears, and whether its calls carry a person's data. */
export interface PurposeClass {
  key: string;
  providers: readonly string[];
  personal: boolean;
}

/**
 * Why a model can't be a candidate here (it shows, disabled, with the reason): its provider isn't
 * cleared for the class, it has no key, or it can't do what the purpose needs. `development` is
 * allowed, with a note that it never runs in production.
 */
export type CandidateProblem = 'not_cleared' | 'no_credentials' | 'no_tools' | 'no_search';

/** A model from the catalog, with its prices, what it does here, and its measured time. */
export interface CatalogModel extends Candidate {
  /** USD per million tokens. */
  inputUsdPerM: number;
  outputUsdPerM: number;
  /** p50 of its ok calls for this purpose over 24 hours; null without calls. */
  p50Ms: number | null;
  /** What a call of this purpose costs on it, from the mean tokens over 7 days; null without calls. */
  perCallMicroUsd: number | null;
  problem?: CandidateProblem;
  /** Cleared for development only: allowed here, never in production. */
  developmentOnly?: boolean;
}

/** What changed in a draft since the published version. */
export type DraftChange = 'runtime' | 'candidates' | 'choose' | 'instructions' | 'limits';

/** A draft with what it is compared against. */
export interface ProfileDraft {
  purpose: string;
  class: PurposeClass;
  kind: PurposeKind;
  published: ProfileVersion;
  draft: ProfileVersion;
  changes: readonly DraftChange[];
  /** The draft's latest replay comparison, if it has one since its last change. */
  replay: ReplaySummary | null;
}

/** Where a replay comparison's inputs came from. */
export type ReplaySource =
  | { kind: 'logged'; count: number }
  | { kind: 'testSet'; locale: string; count: number };

/** One side of a comparison in numbers. */
export interface ReplaySide {
  version: number;
  candidates: readonly Candidate[];
  choose: ChoosePolicy;
  /** Cases whose answer passed every check. */
  passed: number;
  /** Cases that failed a check, and cases that ended in an error or timeout. */
  failedChecks: number;
  errors: number;
  costMicroUsd: number;
  p50Ms: number | null;
  /** The published side's answers come from the log where they exist. */
  fromLog: number;
}

export interface ReplaySummary {
  at: string;
  by: string;
  source: ReplaySource;
  status: 'running' | 'done';
  /** Cases done so far, of `source.count`. */
  done: number;
  published: ReplaySide;
  draft: ReplaySide;
}

/** One side's answer to a case. */
export interface ReplayAnswer {
  status: AiStatus;
  output: unknown;
  provider: string;
  model: string;
  checks: readonly { check: string; passed: boolean }[];
  costMicroUsd: number;
  latencyMs: number;
  /** Taken from the log, not run again. */
  fromLog: boolean;
}

export interface ReplayCase {
  id: string;
  input: unknown;
  /** Null until that side has answered; in a finished comparison, it never did. */
  published: ReplayAnswer | null;
  draft: ReplayAnswer | null;
}

export interface ReplayComparison extends ReplaySummary {
  purpose: string;
  cases: readonly ReplayCase[];
}

/** Spend by day, and each group's spend this month. */
export interface UsageDay {
  /** `YYYY-MM-DD`. */
  day: string;
  costMicroUsd: number;
}

export type UsageBy = 'purpose' | 'class' | 'provider' | 'model';
export const USAGE_BY = ['purpose', 'class', 'provider', 'model'] as const;

export interface UsageGroup {
  key: string;
  /** A model's provider. */
  provider?: string;
  calls: number;
  tokensIn: number;
  tokensOut: number;
  costMicroUsd: number;
}

/** A purpose's spend today beside its daily cap. */
export interface PurposeToday {
  purpose: string;
  todayMicroUsd: number;
  dailyCapMicroUsd: number | null;
}

export interface UsageSummary {
  today: { calls: number; costMicroUsd: number };
  month: { calls: number; costMicroUsd: number; tokensIn: number; tokensOut: number };
  /** The last 30 days, oldest first. */
  days: readonly UsageDay[];
  /** This month's spend, grouped. */
  groups: Readonly<Record<UsageBy, readonly UsageGroup[]>>;
  purposes: readonly PurposeToday[];
}
