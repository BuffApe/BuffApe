// AI › Calls on the server: the log filtered by purpose, status or a product's reference, its
// totals for the same filters, and one call in full. Opening a call whose class carries personal
// data is a sensitive read, recorded in the audit log.
import {
  type AI_STATUSES,
  type AiCallDetail,
  type AiCallRow,
  type CallTotals,
  getAiCall,
  type UsageTotals,
} from '@buffcore/contracts/ai';
import type { InferEntity } from '@buffcore/db';
import { type Ctx, notFound, pageOf } from '@buffcore/server';
import { aiConfig } from './config.ts';
import { AiCall } from './entities.ts';

type Call = InferEntity<typeof AiCall>;

export interface CallFilters {
  purpose?: string | undefined;
  status?: (typeof AI_STATUSES)[number] | undefined;
  ref?: string | undefined;
}

/** The filters as SQL on `ai_calls c`; `ref` matches any value in the call's `refs`. */
function where(f: CallFilters): { sql: string; params: string[] } {
  const parts: string[] = [];
  const params: string[] = [];
  if (f.purpose) {
    parts.push('c.purpose = ?');
    params.push(f.purpose);
  }
  if (f.status) {
    parts.push('c.status = ?');
    params.push(f.status);
  }
  if (f.ref) {
    parts.push('exists (select 1 from jsonb_each_text(c.refs) r where r.value = ?)');
    params.push(f.ref);
  }
  return { sql: parts.join(' and ') || 'true', params };
}

export function toCallRow(r: Call): AiCallRow {
  return {
    id: r.id,
    at: r.at.toISOString(),
    purpose: r.purpose,
    profileVersion: r.profileVersion,
    runtime: r.runtime,
    provider: r.provider,
    model: r.model,
    status: r.status,
    fallbackUsed: r.fallbackUsed,
    locale: r.locale,
    tokensIn: r.tokensIn,
    tokensOut: r.tokensOut,
    costMicroUsd: Number(r.costMicroUsd),
    latencyMs: r.latencyMs,
    requestId: r.requestId ?? null,
    streamed: r.steps != null,
  };
}

/** Newest first, a page at a time. */
export async function listCalls(
  ctx: Ctx,
  query: CallFilters & { cursor?: string | undefined; limit: number },
) {
  const filter = where(query);
  const rows = await ctx.em
    .createQueryBuilder(AiCall, 'c')
    .where(filter.sql, filter.params)
    .andWhere(query.cursor ? { id: { $lt: query.cursor } } : {})
    .orderBy({ id: 'desc' })
    .limit(query.limit + 1)
    .getResultList();
  return pageOf(rows.map(toCallRow), query.limit);
}

/** What every totals query sums on `ai_calls c`, and how a row of it reads back (`toSums`). */
export const SUM_COLUMNS = `count(c.id)::int as calls,
       coalesce(sum(c.cost_micro_usd), 0) as cost,
       coalesce(sum(c.tokens_in), 0) as tokens_in,
       coalesce(sum(c.tokens_out), 0) as tokens_out`;

export interface SumRow {
  calls: number;
  cost: string;
  tokens_in: string;
  tokens_out: string;
}

export function toSums(row: SumRow | undefined): UsageTotals {
  return {
    calls: row?.calls ?? 0,
    costMicroUsd: Number(row?.cost ?? 0),
    tokensIn: Number(row?.tokens_in ?? 0),
    tokensOut: Number(row?.tokens_out ?? 0),
  };
}

/** Totals over every matching call; the latency percentiles are null with no calls. */
export async function callTotals(ctx: Ctx, filters: CallFilters): Promise<CallTotals> {
  const filter = where(filters);
  const [row] = await ctx.em.execute<(SumRow & { p50: number | null; p95: number | null })[]>(
    `select ${SUM_COLUMNS},
       percentile_cont(0.5) within group (order by c.latency_ms) as p50,
       percentile_cont(0.95) within group (order by c.latency_ms) as p95
     from ai_calls c where ${filter.sql}`,
    filter.params,
  );
  const ms = (v: number | null | undefined) => (v == null ? null : Math.round(Number(v)));
  return { ...toSums(row), p50Ms: ms(row?.p50), p95Ms: ms(row?.p95) };
}

/** The purpose's class now, and whether reading its calls is audited (unknown purposes are). */
export function classOf(ctx: Ctx, purpose: string): { name: string; personal: boolean } {
  const def = ctx.app.modules.flatMap((m) => m.purposes ?? []).find((p) => p.key === purpose);
  if (!def) return { name: '', personal: true };
  return { name: def.class, personal: Boolean(aiConfig(ctx.app).classes[def.class]?.personal) };
}

/** One call in full with the other calls of its request; audited when its class is personal. */
export async function openCall(ctx: Ctx, callId: string) {
  const call = await ctx.em.findOne(AiCall, { id: callId });
  if (!call) throw notFound();
  const cls = classOf(ctx, call.purpose);
  if (cls.personal)
    await ctx.app.hooks.call('server.audit', ctx, {
      action: `ai.${getAiCall.name}`,
      objectType: 'call',
      objectId: callId,
      result: 'ok',
    });
  const others = call.requestId
    ? await ctx.em.find(
        AiCall,
        { requestId: call.requestId, id: { $ne: callId } },
        { orderBy: { id: 'asc' } },
      )
    : [];
  const detail: AiCallDetail = {
    ...toCallRow(call),
    class: cls.name,
    input: call.input ?? null,
    output: call.output ?? null,
    steps: call.steps ?? null,
    refs: call.refs ?? {},
    error: call.error ?? null,
    checks: call.checks ?? [],
  };
  return { call: detail, sameRequest: others.map(toCallRow), audited: cls.personal };
}
