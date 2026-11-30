import type { App, Ctx } from '@buffcore/server';
import { AiUnavailable, aiConfig, findPurpose, runPurpose } from '../ai/index.ts';
import {
  addVersion,
  checkContent,
  createItem,
  type DraftSource,
  findItem,
  findSet,
  findVersion,
  saveDraft,
  submitSet,
} from '../content/index.ts';
import { must } from '../shared/must.ts';
import { type GeneratedItems, type GenerationKindConfig, generationConfig } from './config.ts';
import { GenerationRun } from './entities.ts';
import { sentBackItem, settleItem } from './regenerate.ts';
import { endRun, finishRun, writeRun } from './runs.ts';
import {
  TRANSLATE_PURPOSE,
  type Translation,
  translatedItem,
  translationKind,
  translationOf,
} from './translate.ts';

/** How often a running run looks whether it was cancelled, to stop an AI call under way. */
const CANCEL_CHECK_MS = 1000;

/** The run is no longer running (it was cancelled): its job stops and writes nothing more. */
class RunStopped extends Error {}

/** What a run's steps share while its job works. */
export interface RunJob {
  runId: string;
  kind: string;
  config: GenerationKindConfig;
  /** The kind's input the run was started with. */
  input: Record<string, unknown>;
  set: { id: string; locale: string };
  /** A run that regenerates one item sent back from review: the item and the reviewer's note. */
  redo: { itemId: string; note: string } | null;
  /** A translation run: the items it translates and BuffCore's translation checks. */
  translation?: Translation;
  /** Aborts an AI call under way once the run is cancelled. */
  signal: AbortSignal;
  /** Called before each AI call: throws unless the run is still running. */
  live(): Promise<void>;
  /** Writes in one transaction holding the run's row; throws unless the run is still running. */
  write(fn: (tx: Ctx) => Promise<void>): Promise<void>;
}

/** One of the run's drafts, as its tries see it: the content saved now. */
export interface RunItem {
  itemId: string;
  versionId: string;
  key: string;
  content: Record<string, unknown>;
}

/**
 * A signal that aborts once the run is cancelled (by anyone, in any process): its row is read
 * every second while the run works.
 */
function cancelSignal(app: App, runId: string) {
  const stop = new AbortController();
  const timer = setInterval(() => {
    app.orm.em
      .fork()
      .execute<{ status: string }[]>('select status from generation_runs where id = ?', [runId])
      .then(([row]) => {
        if (row?.status !== 'running') stop.abort();
      })
      .catch(() => undefined); // the next look tries again
  }, CANCEL_CHECK_MS);
  return { signal: stop.signal, close: () => clearInterval(timer) };
}

/**
 * Write one generated item as the run's draft in its set: a new item, or a new draft of an
 * existing one (its code checks run either way). An item whose draft is in another set is refused,
 * so a run never changes someone else's set.
 */
async function writeDraft(
  ctx: Ctx,
  job: RunJob,
  generated: GeneratedItems['items'][number],
  source: DraftSource,
): Promise<RunItem> {
  const { key } = generated;
  const { kind, set } = job;
  const content = checkContent(ctx, kind, generated.content);
  const where = { kind, key, locale: set.locale };
  const item = job.translation
    ? await translatedItem(ctx, job.translation, where)
    : await findItem(ctx.em, where);
  let itemId: string;
  let versionId: string;
  if (!item) {
    const created = await createItem(ctx, { kind, key, locale: set.locale, content }, source);
    itemId = created.id;
    versionId = created.versions[0]?.id ?? '';
  } else {
    const draft = item.draftVersionId
      ? await findVersion(ctx.em, { id: item.draftVersionId })
      : null;
    if (draft?.setId && draft.setId !== set.id) {
      throw new Error(`"${key}" has a draft in another set`);
    }
    itemId = item.id;
    versionId = (await saveDraft(ctx, item.id, content, source)).id;
  }
  await addVersion(ctx, set.id, versionId, source);
  return { itemId, versionId, key, content };
}

/** Generate the kind's items through its purpose (with the kind's tools) and save them as drafts. */
async function generateItems(ctx: Ctx, job: RunJob): Promise<RunItem[]> {
  const purpose = findPurpose(ctx, job.config.purpose);
  const { output } = await runPurpose<GeneratedItems>(ctx, aiConfig(ctx.app), purpose, {
    purpose: purpose.key,
    input: job.input,
    locale: job.set.locale,
    refs: { run: job.runId },
    ...(job.config.tools ? { tools: job.config.tools } : {}),
    signal: job.signal,
  });
  const items: RunItem[] = [];
  await job.write(async (tx) => {
    for (const generated of output.items) {
      items.push(await writeDraft(tx, job, generated, { runId: job.runId }));
    }
  });
  return items;
}

/** The job's view of its run, with its cancel signal. */
async function startJob(ctx: Ctx, runId: string, signal: AbortSignal): Promise<RunJob> {
  // Read apart from the job's context, so the actions lock and read the rows afresh.
  const em = ctx.em.fork();
  const run = await em.findOneOrFail(GenerationRun, { id: runId });
  const set = await must(findSet(em, { id: run.setId }), "The run's set");
  const translating = run.purpose === TRANSLATE_PURPOSE;
  const config = translating
    ? translationKind(ctx.app, run.kind)
    : generationConfig(ctx.app).kinds[run.kind];
  if (!config) throw new Error(`Runs no longer generate "${run.kind}"`);
  const status = () =>
    ctx.app.orm.em
      .fork()
      .execute<{ status: string }[]>('select status from generation_runs where id = ?', [runId]);
  return {
    runId,
    kind: run.kind,
    config,
    input: run.input,
    set: { id: set.id, locale: set.locale ?? ctx.app.product.locales[0] ?? 'en' },
    redo: run.redo ?? null,
    ...(translating ? { translation: await translationOf(em, run) } : {}),
    signal,
    live: async () => {
      if (signal.aborted || (await status())[0]?.status !== 'running') throw new RunStopped();
    },
    write: async (fn) => {
      if (!(await writeRun(ctx, runId, fn))) throw new RunStopped();
    },
  };
}

/**
 * The run job: generate the kind's items through its purpose and save them as the run's drafts in
 * its set (or, for an item sent back, take that one draft), put each through its tries (code
 * checks, AI QA, at most two regenerations), and submit the set for review. A cancel stops it
 * before its next AI call or write; a failure is recorded on the run, and its set let go. Its
 * writes commit as it goes, on an entity manager of its own, not with the job's done mark: people
 * watch the run's progress and may cancel it. A second run of the job finds it no longer queued.
 */
export async function runGeneration(payload: unknown, job: Ctx): Promise<void> {
  const ctx: Ctx = { ...job, em: job.em.fork() };
  const { runId } = payload as { runId: string };
  const started = await ctx.em.nativeUpdate(
    GenerationRun,
    { id: runId, status: 'queued' },
    { status: 'running' },
  );
  if (!started) return; // cancelled before it began
  const cancel = cancelSignal(ctx.app, runId);
  try {
    const job = await startJob(ctx, runId, cancel.signal);
    const items = job.redo ? await sentBackItem(ctx, job) : await generateItems(ctx, job);
    for (const item of items) await settleItem(ctx, job, item);
    await finishRun(ctx, runId, async (tx) => {
      await submitSet(tx, job.set.id, { runId });
    });
  } catch (error) {
    if (error instanceof RunStopped) return; // cancelled: the run has ended already
    // A cancelled run has ended already: endRun answers false and changes nothing.
    const message = error instanceof Error ? error.message : String(error);
    await endRun(ctx, runId, 'failed', message);
    // AI that can't answer is the run's outcome, shown on it; anything else is also an error.
    if (!(error instanceof AiUnavailable)) throw error;
  } finally {
    cancel.close();
  }
}
