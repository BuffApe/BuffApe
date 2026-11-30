import type { ContentCheckResults, ContentQa } from '@buffcore/contracts/content';
import type { GenerationRunItem, QaReport, QaResult } from '@buffcore/contracts/generation';
import type { EntityManager } from '@buffcore/db';
import { type Ctx, notFound } from '@buffcore/server';
import { AI_SQL } from '../ai/index.ts';
import { CONTENT_SQL, findSet } from '../content/index.ts';
import { GenerationRun } from './entities.ts';
import { MAX_TRIES } from './qa.ts';

/** The QA report: how a set's items came through their tries, and what its runs cost. */

interface VersionRow {
  item_id: string;
  version_id: string;
  key: string;
  locale: string;
  run_id: string | null;
  checks: ContentCheckResults;
  qa: ContentQa | null;
}

/** A run still at work on a set: a set is held by one run at a time. */
type Active = { id: string; redo: { itemId: string; note: string } | null } | null;

/**
 * Whether the set's active run still has tries left on this version: the run hasn't saved a
 * passing or a third try of it. An item sent back is the run's from the start; until the run
 * saves its first try, its `qa` is still the earlier run's.
 */
function working(active: Active, v: VersionRow): boolean {
  if (!active) return false;
  if (active.redo ? active.redo.itemId !== v.item_id : v.run_id !== active.id) return false;
  if (v.run_id !== active.id) return true;
  return !v.qa?.passed && (v.qa?.attempts ?? 0) < MAX_TRIES;
}

/** How a version came through: working, passed, regenerated or flagged; null when no run checked it. */
function resultOf(isWorking: boolean, qa: ContentQa | null): QaResult | null {
  if (isWorking) return 'working';
  if (!qa) return null;
  if (!qa.passed) return 'flagged';
  return qa.attempts > 1 ? 'regenerated' : 'passed';
}

const ids = (list: readonly string[]) => list.map(() => '?').join(', ');

/** What each item's own AI calls (AI QA, regenerations) cost in these runs, by item. */
async function itemCosts(em: EntityManager, runIds: string[]): Promise<Map<string, number>> {
  const rows = await em.execute<{ item: string; cost: string }[]>(
    `select refs->>'item' as item, sum(cost_micro_usd) as cost from ${AI_SQL.calls} c
     where refs->>'run' in (${ids(runIds)}) and refs->>'item' is not null group by 1`,
    runIds,
  );
  return new Map(rows.map((r) => [r.item, Number(r.cost)]));
}

/** For a run's items: the runs that took over items it wrote, by version. */
async function takenOver(
  em: EntityManager,
  rows: VersionRow[],
  forRun: { id: string; redo?: { itemId: string } | null } | undefined,
) {
  const later = (v: VersionRow) =>
    forRun && v.run_id && v.run_id !== forRun.id && v.item_id !== forRun.redo?.itemId
      ? v.run_id
      : null;
  const runIds = [...new Set(rows.flatMap((v) => later(v) ?? []))];
  const runs = runIds.length ? await em.find(GenerationRun, { id: { $in: runIds } }) : [];
  const shown = new Map(runs.map((r) => [r.id, { id: r.id, displayId: r.displayId }]));
  return (v: VersionRow) => shown.get(later(v) ?? '') ?? null;
}

/**
 * Versions as the report and a run show them, ordered by key: `where` picks them (on `v`,
 * `content_versions`); costs count the calls of `runIds`. For a run (`forRun`), an item a later
 * run took over names that run.
 */
export async function qaItems(
  em: EntityManager,
  setId: string,
  where: { sql: string; params: unknown[] },
  runIds: string[],
  forRun?: { id: string; redo?: { itemId: string } | null },
): Promise<GenerationRunItem[]> {
  const rows = await em.execute<VersionRow[]>(
    `select i.id as item_id, v.id as version_id, i.key, i.locale, v.run_id, v.checks, v.qa
     from ${CONTENT_SQL.versions} v join ${CONTENT_SQL.items} i on i.id = v.item_id
     where ${where.sql} order by i.key, i.locale`,
    where.params,
  );
  const run = await em.findOne(GenerationRun, { setId, status: { $in: ['queued', 'running'] } });
  const active: Active = run && { id: run.id, redo: run.redo ?? null };
  const costs = await itemCosts(em, runIds);
  const movedTo = await takenOver(em, rows, forRun);
  return rows.map((v) => {
    const isWorking = working(active, v);
    return {
      itemId: v.item_id,
      versionId: v.version_id,
      key: v.key,
      locale: v.locale,
      checks: v.checks,
      qa: v.qa,
      result: resultOf(isWorking, v.qa),
      costMicroUsd: costs.get(v.item_id) ?? 0,
      note: isWorking && active?.redo ? active.redo.note : null,
      movedTo: movedTo(v),
    };
  });
}

/**
 * A set's QA report: the run that wrote it, what every run on it cost (generation, AI QA,
 * regenerations, items sent back), and each of its versions with its checks, tries and result.
 * Null for a set no run wrote.
 */
export async function getQaReport(ctx: Ctx, setId: string): Promise<QaReport | null> {
  const set = await findSet(ctx.em, { id: setId });
  if (!set) throw notFound();
  const runs = await ctx.em.find(GenerationRun, { setId }, { orderBy: { id: 'asc' } });
  const [first] = runs;
  if (!first) return null;
  const runIds = runs.map((r) => r.id);
  const [total] = await ctx.em.execute<{ cost: string }[]>(
    `select coalesce(sum(cost_micro_usd), 0) as cost from ${AI_SQL.calls} c
     where refs->>'run' in (${ids(runIds)})`,
    runIds,
  );
  return {
    setId,
    run: { id: first.id, displayId: first.displayId, status: first.status },
    costMicroUsd: Number(total?.cost ?? 0),
    items: await qaItems(ctx.em, setId, { sql: 'v.set_id = ?', params: [setId] }, runIds),
  };
}
