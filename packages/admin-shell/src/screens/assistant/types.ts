// Admin › Assistant (items 4 and 5; drawn first): what an operator sees when they ask
// in plain words, what the assistant looked at, the ways to reach people it found, and the plan it
// proposes. Props in, UI out: the wiring maps the agent run and the plan onto these later.

/** Where the page is: nothing asked yet, to a plan approved and run. */
export type AssistantStage =
  | 'empty'
  | 'asking'
  | 'answered'
  | 'failed'
  | 'planned'
  | 'running'
  | 'waiting'
  | 'stopped'
  | 'done';

/** One thing the assistant read, by calling an action the operator can already reach. */
export interface AssistantRead {
  id: string;
  /** The action in words ("Read a form's answers"). */
  action: string;
  /** `<package>.<name>`, shown on demand. */
  actionKey: string;
  /** What it found, in words; absent until it has run. */
  found?: string;
  state: 'done' | 'running' | 'next' | 'refused';
}

/** One way to reach people: a channel an installed extension can send through. */
export interface AssistantChannel {
  key: string;
  label: string;
  /** False when no installed extension sends through it. */
  canSend: boolean;
  /** Of the people found: how many can be reached this way, and how many agreed to it. */
  reachable: number;
  agreed: number;
  /** Why it can't send, in words. */
  note?: string;
}

/** One person found, and the channels they agreed to (consent is always the person's). */
export interface AssistantPerson {
  id: string;
  name: string;
  /** Channel keys they agreed to. */
  agreedTo: readonly string[];
}

export type StepState =
  | 'proposed'
  | 'done'
  | 'running'
  | 'next'
  | 'failed'
  | 'not-run'
  | 'waiting'
  | 'refused';

/** A step's input, in words. */
export interface StepField {
  key: string;
  label: string;
  value: string;
  long?: boolean;
  kind?: 'string' | 'number' | 'boolean' | 'json';
}

/** When a step runs: right after approval, or at a set time (ISO). */
export type StepWhen = { kind: 'now' } | { kind: 'at'; at: string };

export interface PlanStep {
  id: string;
  /** The action in words ("Email the people who asked for weekly orders"). */
  action: string;
  actionKey: string;
  /** What it does, in one plain line. */
  summary: string;
  fields: readonly StepField[];
  input?: { params?: Record<string, unknown>; query?: Record<string, unknown>; body?: unknown };
  /** Whom it reaches; absent when it reaches no one. */
  reach?: { people?: number; channel: string; listed?: boolean } | null;
  /** Costs in millionths of a US dollar. */
  aiMicro: number;
  sendMicro: number | null;
  when: StepWhen;
  state: StepState;
  /** An always-human action asks on its own, even inside an approved plan. */
  alwaysHuman?: boolean;
  /** The data class kept something out: which answer and why, plainly. */
  refusal?: { field: string; reason: string };
  canEdit?: boolean;
  /** For a failed step: what failed, and what to do. */
  failure?: { what: string; todo: string };
  /** When it ran (ISO). */
  ranAt?: string;
}

export interface AssistantPlan {
  title: string;
  steps: readonly PlanStep[];
  /** People reached by the whole plan, counted once each. */
  people: number | null;
  /** The ask's measured AI cost, once for the whole plan. */
  aiMicro?: number | null;
  listed?: boolean;
  /** Who approved it and when (ISO); absent before approval. */
  approvedBy?: { name: string; at: string; id: string; self?: boolean };
  stoppedBy?: { id: string; at: string };
}

/** One line of the audit: what ran, as whose approval. */
export interface AssistantAuditLine {
  at: string;
  stepId: string;
  text: string;
}

export interface AssistantData {
  stage: AssistantStage;
  /** The AI purpose that serves the page, and what its data class keeps out, in words. */
  purpose: { key: string; sees: string; keepsOut: string };
  examples: readonly string[];
  question?: string;
  reads: readonly AssistantRead[];
  channels: readonly AssistantChannel[];
  people: readonly AssistantPerson[];
  /** How many people the question found, in all. */
  found?: number;
  answer?: string;
  plan?: AssistantPlan;
  audit: readonly AssistantAuditLine[];
}
