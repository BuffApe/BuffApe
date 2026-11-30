import { AI_STATUSES, type CallCheck } from '@buffcore/contracts/ai';
import { defineEntity, p, primaryId } from '@buffcore/db';
import type { Candidate, Choose, ProfileSpec } from './config.ts';

/**
 * A draft's replay comparison (`ai/replay.ts`), kept on its row until the draft changes: who
 * started it, against which published version, on which cases. Its answers are `ai_calls` rows
 * with `refs.replay` set to its ID.
 */
export interface ReplayRecord {
  id: string;
  at: string;
  by: string;
  published: number;
  source: { kind: 'logged' } | { kind: 'testSet'; locale: string };
  /** Logged: the replayed calls' IDs. Test set: the cases' numbers, from 1. */
  cases: string[];
  status: 'running' | 'done';
}

/** The versioned choice of how a purpose runs: draft → published → previous. */
export const AiProfile = defineEntity({
  name: 'AiProfile',
  tableName: 'ai_profiles',
  uniques: [{ properties: ['purpose', 'versionNo'] }],
  properties: {
    id: primaryId(),
    purpose: p.text(),
    versionNo: p.integer(),
    state: p.enum(['draft', 'published', 'previous'] as const),
    runtime: p.text(),
    /** One to three `{ provider, model }`, in the person's order. */
    candidates: p.json<Candidate[]>(),
    /** How one is chosen: `listed`, `cheapest` or `fastest`. */
    choose: p.enum(['listed', 'cheapest', 'fastest'] as const satisfies readonly Choose[]),
    instructions: p.text(),
    limits: p.json<ProfileSpec['limits']>(),
    publishedBy: p.text().nullable(),
    publishedAt: p.datetime().nullable(),
    createdAt: p.datetime().onCreate(() => new Date()),
    /** Who started a draft (an operator ID); null for a version the product's code published. */
    createdBy: p.text().nullable(),
    /** The draft's replay comparison since its last change; kept when it is published. */
    replay: p.json<ReplayRecord>().nullable(),
  },
});

/**
 * One model step of the tool loop: what it wrote, the tools it called with their results, and the
 * pages it cited (a `research` purpose's web search).
 */
export interface CallStep {
  text: string;
  toolCalls: { tool: string; input: unknown; output?: unknown; error?: string }[];
  sources?: { url: string; title?: string }[];
}

/** One row per call, failures too. Payloads are redacted and deleted after the product's retention; cost stays. */
export const AiCall = defineEntity({
  name: 'AiCall',
  tableName: 'ai_calls',
  indexes: [
    { properties: ['purpose', 'at'] },
    // A generation run's calls, for its cost and provenance.
    {
      name: 'ai_calls_run_index',
      expression: `create index "ai_calls_run_index" on "ai_calls" (("refs"->>'run'))`,
    },
  ],
  properties: {
    id: primaryId(),
    at: p.datetime(),
    purpose: p.text(),
    profileVersion: p.integer(),
    runtime: p.text(),
    provider: p.text(),
    model: p.text(),
    status: p.enum(AI_STATUSES),
    fallbackUsed: p.boolean(),
    locale: p.text(),
    input: p.json<unknown>().nullable(),
    output: p.json<unknown>().nullable(),
    /** Streamed calls, calls with tools and agent runs: each step's text and tool calls (a payload). */
    steps: p.json<CallStep[]>().nullable(),
    tokensIn: p.integer(),
    tokensOut: p.integer(),
    costMicroUsd: p.bigint('number'),
    latencyMs: p.integer(),
    requestId: p.text().nullable(),
    personRef: p.text().nullable(),
    refs: p.json<Record<string, string>>().nullable(),
    error: p.text().nullable(),
    /** The product's checks on the answer (`noteChecks`): code names and results, not a payload. */
    checks: p.json<CallCheck[]>().nullable(),
  },
});
