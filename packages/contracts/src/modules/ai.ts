import { z } from 'zod';
import { cursorQuery, page, zId } from '../common.ts';
import { route } from '../route.ts';
import { UsageTotals } from './ai-usage.ts';

export const AI_STATUSES = [
  'ok',
  'error',
  'timeout',
  'check_failed',
  'killed',
  'capped',
  'refused',
  /** A streamed call its caller stopped (e.g. the person interrupted); it logs the text produced. */
  'aborted',
] as const;

export const AiCallRow = z.object({
  id: zId,
  at: z.iso.datetime(),
  purpose: z.string(),
  profileVersion: z.number(),
  runtime: z.string(),
  provider: z.string(),
  model: z.string(),
  status: z.enum(AI_STATUSES),
  fallbackUsed: z.boolean(),
  locale: z.string(),
  tokensIn: z.number(),
  tokensOut: z.number(),
  costMicroUsd: z.number(),
  latencyMs: z.number(),
  requestId: z.string().nullable(),
  /** It streamed (it has steps). A call stopped before it streamed, such as a killed one, did not. */
  streamed: z.boolean(),
});
export type AiCallRow = z.infer<typeof AiCallRow>;

/** The log's filters. `ref` matches any reference the product attached (a session or lesson ID). */
const callFilters = z.object({
  purpose: z.string().optional(),
  status: z.enum(AI_STATUSES).optional(),
  ref: z.string().max(200).optional(),
});

export const listAiCalls = route({
  method: 'GET',
  path: '/v1/admin/ai/calls',
  query: cursorQuery.extend(callFilters.shape),
  response: page(AiCallRow),
  roles: ['owner'],
  name: 'list_calls',
  description:
    'The AI log: every call with its purpose, profile version, model, status, tokens, cost and latency. Filters: purpose, status, and `ref`, any reference the product attached to a call.',
  closedBecause: "An operator's console action",
});

/** Totals over every call the filters match, not only a page. Times are null with no calls. */
export const CallTotals = UsageTotals.extend({
  p50Ms: z.number().nullable(),
  p95Ms: z.number().nullable(),
});
export type CallTotals = z.infer<typeof CallTotals>;

export const aiCallTotals = route({
  method: 'GET',
  path: '/v1/admin/ai/calls/totals',
  query: callFilters,
  response: CallTotals,
  roles: ['owner'],
  name: 'get_call_totals',
  mcp: true,
  description:
    'Totals for the AI log under the same filters: calls, cost, tokens in and out, and the median and 95th-percentile latency.',
});

/**
 * One model step of a streamed call: what it wrote, the tools it called with their results, and the
 * pages it cited (a `research` purpose's web search).
 */
export const CallStep = z.object({
  text: z.string(),
  toolCalls: z.array(
    z.object({
      tool: z.string(),
      input: z.unknown(),
      output: z.unknown().optional(),
      error: z.string().optional(),
    }),
  ),
  sources: z.array(z.object({ url: z.string(), title: z.string().optional() })).optional(),
});
export type CallStep = z.infer<typeof CallStep>;

/**
 * A check the product ran on a call's answer, by its code name (e.g. `reveal`), and whether the
 * answer passed it: what `noteChecks(ctx, callId, …)` records.
 */
export const CallCheck = z.object({ check: z.string(), passed: z.boolean() });
export type CallCheck = z.infer<typeof CallCheck>;

/** One call in full: its row, its class, what went in and came out, and a streamed call's steps. */
export const AiCallDetail = AiCallRow.extend({
  /** The purpose's class: what data it may get. Empty when no module declares the purpose now. */
  class: z.string(),
  input: z.unknown(),
  /** Null when nothing came out (a call that failed or was switched off). */
  output: z.unknown(),
  /** A streamed call's steps in order; null for a one-shot call. */
  steps: z.array(CallStep).nullable(),
  /** The product's references: `{ sessionId: '…' }`. */
  refs: z.record(z.string(), z.string()),
  /** Why it failed, as the server logged it. */
  error: z.string().nullable(),
  /** The product's checks on its answer, in the order it noted them; empty when it noted none. */
  checks: z.array(CallCheck),
});
export type AiCallDetail = z.infer<typeof AiCallDetail>;

export const getAiCall = route({
  method: 'GET',
  path: '/v1/admin/ai/calls/:callId',
  params: z.object({ callId: zId }),
  response: z.object({
    call: AiCallDetail,
    /** The other calls with the same request ID, e.g. the fallback profile's attempt. */
    sameRequest: z.array(AiCallRow),
    /** The call's class carries personal data, so this read was recorded in the audit log. */
    audited: z.boolean(),
  }),
  roles: ['owner'],
  name: 'get_call',
  description:
    "One AI call in full: input, output, a streamed call's steps and tool calls, the checks the product noted on it, and the other calls of its request. Reading a call whose class carries personal data is audited.",
  closedBecause: "An operator's console action",
});

export * from './ai-profiles.ts';
export * from './ai-usage.ts';
