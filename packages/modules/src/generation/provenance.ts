import type { Provenance, ProvenanceCall } from '@buffcore/contracts/generation';
import { type Ctx, notFound } from '@buffcore/server';
import { AI_SQL } from '../ai/index.ts';
import { findItem, findSet, findVersion } from '../content/index.ts';
import { must } from '../shared/must.ts';
import { GenerationRun } from './entities.ts';
import { runCost } from './estimate.ts';

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

/**
 * Where a version came from, read from where each fact already is: the version (who made it,
 * checks, QA, hand edit), its run (purpose, cost, who started it), the run's AI calls (profile
 * versions and models; the rows outlive their payloads) and its set (who approved it, when).
 */
export async function getProvenance(ctx: Ctx, versionId: string): Promise<Provenance> {
  const version = await findVersion(ctx.em, { id: versionId });
  if (!version) throw notFound();
  const item = await must(findItem(ctx.em, { id: version.itemId }), "The version's item");
  const set = version.setId ? await findSet(ctx.em, { id: version.setId }) : null;
  const run = version.runId ? await ctx.em.findOne(GenerationRun, { id: version.runId }) : null;
  const calls = run
    ? await ctx.em.execute<
        {
          purpose: string;
          profile_version: number;
          provider: string;
          model: string;
          n: number;
          cost: string;
        }[]
      >(
        `select purpose, profile_version, provider, model, count(*)::int as n,
           sum(cost_micro_usd) as cost
         from ${AI_SQL.calls} c where refs->>'run' = ?
         group by purpose, profile_version, provider, model order by min(at)`,
        [run.id],
      )
    : [];
  return {
    versionId: version.id,
    itemId: item.id,
    kind: item.kind,
    key: item.key,
    locale: item.locale,
    versionNo: version.versionNo,
    state: version.state,
    createdBy: version.createdBy,
    createdAt: version.createdAt.toISOString(),
    editedByHand: version.editedByHand,
    checks: version.checks,
    qa: version.qa ?? null,
    run: run && {
      id: run.id,
      displayId: run.displayId,
      purpose: run.purpose,
      status: run.status,
      costMicroUsd: run.costMicroUsd ?? (await runCost(ctx.em, run.id)),
      startedBy: run.startedBy,
      startedAt: run.startedAt.toISOString(),
    },
    calls: calls.map(
      (c): ProvenanceCall => ({
        purpose: c.purpose,
        profileVersion: c.profile_version,
        provider: c.provider,
        model: c.model,
        calls: c.n,
        costMicroUsd: Number(c.cost),
      }),
    ),
    set: set && { id: set.id, displayId: set.displayId, title: set.title, state: set.state },
    approvedBy: set?.approvedBy ?? null,
    approvedAt: iso(set?.approvedAt),
    publishedAt: iso(version.publishedAt),
  };
}
