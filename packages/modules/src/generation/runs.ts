import type {
  GenerationRunRow,
  RunStatus,
  GenerationRun as RunView,
} from '@buffcore/contracts/generation';
import type { EntityManager, InferEntity } from '@buffcore/db';
import { validationErrors } from '@buffcore/i18n';
import { AppError, type Ctx, enqueue, notFound, pageOf } from '@buffcore/server';
import {
  CONTENT_SQL,
  createSet,
  findSets,
  guardKind,
  holdSet,
  releaseSet,
} from '../content/index.ts';
import { newDisplayId } from '../shared/display-id.ts';
import { generationConfig } from './config.ts';
import { GenerationRun } from './entities.ts';
import { runEnded } from './errors.ts';
import { estimateRun, runCost } from './estimate.ts';
import { MAX_TRIES } from './qa.ts';
import { qaItems } from './report.ts';

/** Starting, cancelling, ending and reading runs. The job itself is in generate.ts. */

export const RUN_JOB = 'generation.run';

type RunEntity = InferEntity<typeof GenerationRun>;

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
const active: RunStatus[] = ['queued', 'running'];

/** The kind's input as its schema reads it; a misfit is the usual validation error under `body/input`. */
function checkInput(ctx: Ctx, kind: string, input: Record<string, unknown>) {
  const config = generationConfig(ctx.app).kinds[kind];
  const result = config?.input.safeParse(input, { error: validationErrors(ctx.locale) });
  if (!result || result.success) return result?.data as Record<string, unknown>;
  throw new AppError('validation_failed', {
    issues: result.error.issues.map((issue) => ({
      path: ['body', 'input', ...issue.path.map(String)].join('/'),
      message: issue.message,
    })),
  });
}

/**
 * Start a run: a new set for its drafts, held in `qa` from the start, the run (with the estimate
 * the person saw) and its job on the worker.
 */
export async function startRun(
  ctx: Ctx,
  body: { kind: string; title: string; input: Record<string, unknown> },
): Promise<RunView> {
  const estimate = await estimateRun(ctx, body.kind); // refuses a kind runs don't generate
  guardKind(ctx, body.kind, 'create'); // and one another package writes
  const input = checkInput(ctx, body.kind, body.input);
  const purpose = generationConfig(ctx.app).kinds[body.kind]?.purpose ?? '';
  const runId = await ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    const set = await createSet(tx, { kind: body.kind, title: body.title });
    await holdSet(tx, set.id);
    const run = em.create(GenerationRun, {
      displayId: await newDisplayId(em, GenerationRun, 'GR'),
      kind: body.kind,
      purpose,
      setId: set.id,
      input,
      estimateMicroUsd: estimate?.costMicroUsd ?? null,
      startedBy: ctx.actor?.id ?? 'system',
    });
    await em.flush();
    return run.id;
  });
  // A run whose job never reached the queue stays queued until someone cancels it.
  await enqueue(ctx, RUN_JOB, { runId }, { key: runId });
  return getRun(ctx, runId);
}

async function lockRun(em: EntityManager, runId: string): Promise<RunEntity> {
  await em.execute('select id from generation_runs where id = ? for update', [runId]);
  // Refreshed: a job's context may hold the row as it was when the job began.
  const run = await em.findOne(GenerationRun, { id: runId }, { refresh: true });
  if (!run) throw notFound();
  return run;
}

/** Record how a run ended, under its row's lock: its cost, and (unless done) its set let go. */
async function closeRun(
  ctx: Ctx,
  run: RunEntity,
  status: Exclude<RunStatus, 'queued' | 'running'>,
  error?: string,
): Promise<void> {
  ctx.em.assign(run, {
    status,
    error: error ?? null,
    costMicroUsd: await runCost(ctx.em, run.id),
    endedAt: new Date(),
  });
  await ctx.em.flush();
  if (status !== 'done') await releaseSet(ctx, run.setId);
}

/**
 * End a run that is still queued or running (cancelled or failed). Answers false when it had
 * already ended, e.g. a cancel got there first; then nothing changes.
 */
export async function endRun(
  ctx: Ctx,
  runId: string,
  status: 'cancelled' | 'failed',
  error?: string,
): Promise<boolean> {
  return ctx.em.transactional(async (em) => {
    const run = await lockRun(em, runId);
    if (!active.includes(run.status)) return false;
    await closeRun({ ...ctx, em }, run, status, error);
    return true;
  });
}

/**
 * Cancel a queued or running run. Its job stops before its next AI call (and stops one under way),
 * and writes nothing more; its set goes back to drafting.
 */
export async function cancelRun(ctx: Ctx, runId: string): Promise<RunView> {
  if (!(await endRun(ctx, runId, 'cancelled'))) throw runEnded;
  return getRun(ctx, runId);
}

/**
 * A job's write, in one transaction holding the run's row (as `endRun` does), so a cancel and a
 * write never cross: nothing happens when the run was cancelled meanwhile. Answers whether it ran.
 */
export async function writeRun(
  ctx: Ctx,
  runId: string,
  write: (ctx: Ctx) => Promise<void>,
  done = false,
): Promise<boolean> {
  return ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    const run = await lockRun(em, runId);
    if (run.status !== 'running') return false;
    await write(tx);
    if (done) await closeRun(tx, run, 'done');
    return true;
  });
}

/** The job's last write (`write` submits the set), after which the run is done. */
export const finishRun = (ctx: Ctx, runId: string, write: (ctx: Ctx) => Promise<void>) =>
  writeRun(ctx, runId, write, true);

/**
 * The versions run `r` wrote (on `v`, `content_versions`): its own, and for the run that wrote a
 * set, the ones a later run on the set took over by regenerating an item sent back from review.
 * Each run lists what it wrote, and the regenerated item says which run has it now.
 */
const WROTE = `(v.run_id = r.id or (r.redo->>'itemId' is null and v.set_id = r.set_id
  and v.run_id in (select g.id from generation_runs g
    where g.set_id = r.set_id and g.redo->>'itemId' is not null and g.id > r.id)))`;

/**
 * Rows as the API shows them: the set's title and state, the drafts written and how many are
 * flagged (a failed last try; while the run works, one with no tries left; an item a later run
 * took over is that run's), the cost so far.
 */
async function toRows(em: EntityManager, runs: RunEntity[]): Promise<GenerationRunRow[]> {
  if (!runs.length) return [];
  const ids = runs.map((r) => r.id);
  const failed = `v.run_id = r.id and v.qa->>'passed' = 'false'`;
  const counts = await em.execute<{ run_id: string; n: number; failed: number; spent: number }[]>(
    `select r.id as run_id, count(*)::int as n,
       count(*) filter (where ${failed})::int as failed,
       count(*) filter (where ${failed} and (v.qa->>'attempts')::int >= ?)::int as spent
     from generation_runs r join ${CONTENT_SQL.versions} v on ${WROTE}
     where r.id in (${ids.map(() => '?').join(', ')}) group by r.id`,
    [MAX_TRIES, ...ids],
  );
  const sets = await findSets(em, { id: { $in: runs.map((r) => r.setId) } });
  const setOf = new Map(sets.map((s) => [s.id, s]));
  const count = new Map(counts.map((c) => [c.run_id, c]));
  return Promise.all(
    runs.map(async (r) => ({
      id: r.id,
      displayId: r.displayId,
      kind: r.kind,
      purpose: r.purpose,
      setId: r.setId,
      setTitle: setOf.get(r.setId)?.title ?? '',
      setState: setOf.get(r.setId)?.state ?? 'drafting',
      status: r.status,
      itemCount: count.get(r.id)?.n ?? 0,
      flaggedCount:
        (active.includes(r.status) ? count.get(r.id)?.spent : count.get(r.id)?.failed) ?? 0,
      costMicroUsd: r.costMicroUsd ?? (await runCost(em, r.id)),
      startedBy: r.startedBy,
      startedAt: r.startedAt.toISOString(),
      endedAt: iso(r.endedAt),
    })),
  );
}

/** Runs, newest first. */
export async function listRuns(
  ctx: Ctx,
  query: {
    kind?: string | undefined;
    status?: RunStatus | undefined;
    cursor?: string | undefined;
    limit: number;
  },
): Promise<{ items: GenerationRunRow[]; nextCursor: string | null }> {
  const runs = await ctx.em.find(
    GenerationRun,
    {
      ...(query.kind ? { kind: query.kind } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.cursor ? { id: { $lt: query.cursor } } : {}),
    },
    { orderBy: { id: 'desc' }, limit: query.limit + 1 },
  );
  const page = pageOf(runs, query.limit);
  return { items: await toRows(ctx.em, page.items), nextCursor: page.nextCursor };
}

/**
 * A run with its input and the drafts it wrote, by key, with their tries, result and cost (a run
 * that regenerates an item sent back shows that item before it saves its first try; an item a
 * later run took over says which run has it now).
 */
export async function getRun(ctx: Ctx, runId: string): Promise<RunView> {
  const run = await ctx.em.findOne(GenerationRun, { id: runId });
  if (!run) throw notFound();
  const [row] = await toRows(ctx.em, [run]);
  const where = {
    sql: `exists (select 1 from generation_runs r where r.id = ? and ${WROTE})
      or (v.item_id = ? and v.set_id = ?)`,
    params: [runId, run.redo?.itemId ?? null, run.setId],
  };
  return {
    ...(row as GenerationRunRow),
    input: run.input,
    estimateMicroUsd: run.estimateMicroUsd ?? null,
    error: run.error ?? null,
    redo: run.redo ?? null,
    items: await qaItems(ctx.em, run.setId, where, [runId], run),
  };
}
