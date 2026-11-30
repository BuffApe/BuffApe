import type { RunEstimate } from '@buffcore/contracts/generation';
import type { EntityManager } from '@buffcore/db';
import type { Ctx } from '@buffcore/server';
import { AI_SQL } from '../ai/index.ts';
import { generationConfig } from './config.ts';
import { kindNotGenerated } from './errors.ts';
import { QA_PURPOSE } from './qa.ts';

/** How many of a purpose's recent calls an estimate reads. */
const RECENT_CALLS = 20;

/** The purposes a run of this kind calls: the kind's generate purpose and AI QA. */
export function runPurposes(ctx: Ctx, kind: string): string[] {
  const config = generationConfig(ctx.app).kinds[kind];
  if (!config) throw kindNotGenerated;
  return [config.purpose, QA_PURPOSE];
}

/**
 * What a run of this kind will likely cost and take: for each purpose it calls, the mean cost and
 * time of its last 20 answered calls, added up. Null when a purpose has no calls yet.
 */
export async function estimateRun(ctx: Ctx, kind: string): Promise<RunEstimate | null> {
  const estimate: RunEstimate = { costMicroUsd: 0, seconds: 0, calls: 0 };
  for (const purpose of runPurposes(ctx, kind)) {
    const [recent] = await ctx.em.execute<{ n: number; cost: number | null; ms: number | null }[]>(
      `select count(*)::int as n, avg(cost_micro_usd)::float8 as cost, avg(latency_ms)::float8 as ms
       from (select cost_micro_usd, latency_ms from ${AI_SQL.calls} c
             where purpose = ? and status = 'ok' order by at desc limit ?) recent`,
      [purpose, RECENT_CALLS],
    );
    if (!recent?.n) return null;
    estimate.costMicroUsd += Math.round(recent.cost ?? 0);
    estimate.seconds += Math.ceil((recent.ms ?? 0) / 1000);
    estimate.calls += recent.n;
  }
  return estimate;
}

/** What a run's AI calls have cost so far: every call whose `refs.run` is the run. */
export async function runCost(em: EntityManager, runId: string): Promise<number> {
  const [row] = await em.execute<{ cost: string }[]>(
    `select coalesce(sum(cost_micro_usd), 0) as cost from ${AI_SQL.calls} c
     where refs->>'run' = ?`,
    [runId],
  );
  return Number(row?.cost ?? 0);
}
