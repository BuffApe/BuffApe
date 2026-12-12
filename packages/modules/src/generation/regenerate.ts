import type { ContentQa, ContentQaReason } from '@buffcore/contracts/content';
import type { GenerationRun as RunView } from '@buffcore/contracts/generation';
import { type Ctx, enqueue, notFound } from '@buffcore/server';
import { AiInputRejected, AiUnavailable, aiConfig, findPurpose, runPurpose } from '../ai/index.ts';
import {
  checkContent,
  findItem,
  findVersion,
  guardKind,
  holdSet,
  lockSet,
  requireState,
  saveDraft,
  setVersionQa,
} from '../content/index.ts';
import { newDisplayId } from '../shared/display-id.ts';
import { must } from '../shared/must.ts';
import { type GeneratedItems, generationConfig } from './config.ts';
import { GenerationRun } from './entities.ts';
import { kindNotGenerated, notGenerated } from './errors.ts';
import type { RunItem, RunJob } from './generate.ts';
import { MAX_TRIES, tryItem } from './qa.ts';
import { getRun, RUN_JOB } from './runs.ts';
import { TRANSLATE_PURPOSE } from './translate.ts';

/** Regeneration: a failed try regenerates with its reasons, at most twice; one item sent back. */

/**
 * Regenerate one item: the kind's generate purpose with the run's input and `redo` (the item's
 * key, its content and why it must change). Answers its new content as the kind's schema reads it.
 */
async function regenerate(
  ctx: Ctx,
  job: RunJob,
  item: RunItem,
  reasons: string[],
): Promise<Record<string, unknown>> {
  await job.live();
  const purpose = findPurpose(ctx, job.config.purpose);
  const { output } = await runPurpose<GeneratedItems>(ctx, aiConfig(ctx.app), purpose, {
    purpose: purpose.key,
    input: { ...job.input, redo: { key: item.key, content: item.content, reasons } },
    locale: job.set.locale,
    refs: { run: job.runId, item: item.itemId },
    ...(job.config.tools ? { tools: job.config.tools } : {}),
    signal: job.signal,
  });
  const next = output.items.find((i) => i.key === item.key) ?? output.items[0];
  if (!next) throw new AiUnavailable(`${purpose.key}: no item in its answer for "${item.key}"`);
  return checkContent(ctx, job.kind, next.content);
}

const said = (r: ContentQaReason) => (r.check ? `${r.check}: ${r.text}` : r.text);

/**
 * A regeneration AI couldn't answer usably (cut off, off its schema, refused), or couldn't be given
 * (the item holds what the input check refuses): why, as a reason.
 */
function unusable(error: unknown): string {
  if (error instanceof AiUnavailable || error instanceof AiInputRejected)
    return `no usable answer: ${error.message}`;
  throw error;
}

/**
 * Put one item through its tries: code checks and AI QA, and after a failed try a regeneration
 * with its reasons (and the reviewer's note, for an item sent back, whose first try is a
 * regeneration with the note). It ends when a try passes, or flagged when the third fails. A
 * regenerated try is saved as the draft before its QA, so a QA tool reads what is under check;
 * its result is saved as the try ends, so the draft and its `qa` always agree. A regeneration with
 * no usable answer is a failed try too, as is AI QA that can't be given the item (`tryItem`): the
 * item keeps its last saved try, and the run goes on.
 */
export async function settleItem(ctx: Ctx, job: RunJob, item: RunItem): Promise<void> {
  const note = job.redo ? [job.redo.note] : [];
  let reasons: ContentQaReason[] = [];
  let current = item;
  let failed: ContentQaReason[] = [];
  for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
    if (attempt > 1 || job.redo) {
      const content = await regenerate(ctx, job, current, [...note, ...failed.map(said)]).catch(
        unusable,
      );
      if (typeof content === 'string') {
        // The next regeneration fixes what the saved try failed; the reviewer reads this one too.
        reasons = [...reasons, { attempt, check: null, text: content }];
        const qa: ContentQa = { passed: false, attempts: attempt, reasons };
        await job.write(async (tx) => {
          await setVersionQa(tx.em, item.versionId, { qa });
        });
        continue;
      }
      current = { ...current, content };
      await job.write(async (tx) => {
        await saveDraft(tx, item.itemId, content, { runId: job.runId });
      });
    }
    const tried = await tryItem(ctx, job, current, attempt);
    failed = tried.failed;
    reasons = [...reasons, ...failed];
    const qa: ContentQa = { passed: failed.length === 0, attempts: attempt, reasons };
    // Every check the try ran, a translation's too, so review shows them beside the kind's.
    await job.write(async (tx) => {
      await setVersionQa(tx.em, item.versionId, { qa, checks: tried.checks });
    });
    if (qa.passed) return;
  }
}

/** A run that regenerates an item sent back: that item's draft in the run's set. */
export async function sentBackItem(ctx: Ctx, job: RunJob): Promise<RunItem[]> {
  const itemId = job.redo?.itemId ?? '';
  const em = ctx.em.fork();
  const version = await must(findVersion(em, { itemId, setId: job.set.id }), 'The draft');
  const item = await must(findItem(em, { id: itemId }), 'The item');
  return [{ itemId, versionId: version.id, key: item.key, content: version.content }];
}

/**
 * Send one item of a set in review back to regenerate with the reviewer's note: a run (its kind
 * and input are those of the run that wrote the version) holds the set and regenerates the item
 * through checks and AI QA, then returns the set to review; its review item stays open.
 */
export async function sendBackItem(ctx: Ctx, versionId: string, note: string): Promise<RunView> {
  const runId = await ctx.em.transactional(async (em) => {
    const version = await findVersion(em, { id: versionId });
    if (!version?.setId) throw notFound();
    // A kind another package writes has its drafts written only through its own actions.
    const item = await findItem(em, { id: version.itemId });
    if (item) guardKind(ctx, item.kind, 'update');
    const source = version.runId ? await em.findOne(GenerationRun, { id: version.runId }) : null;
    if (!source) throw notGenerated;
    // A translated item is translated again; a generated one, generated again by its kind's purpose.
    const purpose =
      source.purpose === TRANSLATE_PURPOSE
        ? TRANSLATE_PURPOSE
        : generationConfig(ctx.app).kinds[source.kind]?.purpose;
    if (!purpose) throw kindNotGenerated;
    requireState(await lockSet(em, version.setId), 'in_review');
    await holdSet({ ...ctx, em }, version.setId);
    const run = em.create(GenerationRun, {
      displayId: await newDisplayId(em, GenerationRun, 'GR'),
      kind: source.kind,
      purpose,
      setId: version.setId,
      input: source.input,
      redo: { itemId: version.itemId, note },
      estimateMicroUsd: null,
      startedBy: ctx.actor?.id ?? 'system',
    });
    await em.flush();
    return run.id;
  });
  await enqueue(ctx, RUN_JOB, { runId }, { key: runId });
  return getRun(ctx, runId);
}
