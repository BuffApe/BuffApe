import { RUN_STATUSES } from '@buffcore/contracts/generation';
import { defineEntity, p, primaryId } from '@buffcore/db';

/**
 * One generation run: a job that generates a content kind's items through its purpose into a set
 * it holds (or regenerates one item sent back from review), puts each through code checks and AI
 * QA, then submits the set for review. Its drafts point back with `run_id`; its AI calls with
 * `refs.run` (and `refs.item` for one item's), from which its cost is summed and stored when it ends.
 */
export const GenerationRun = defineEntity({
  name: 'GenerationRun',
  tableName: 'generation_runs',
  properties: {
    id: primaryId(),
    displayId: p.text().unique(),
    kind: p.text(),
    purpose: p.text(),
    setId: p.uuid().index(),
    /** The kind's input, as its schema read it. */
    input: p.json<Record<string, unknown>>(),
    /** A run that regenerates one item sent back from review: the item and the reviewer's note. */
    redo: p.json<{ itemId: string; note: string }>().nullable(),
    status: p.enum(RUN_STATUSES).default('queued'),
    /** The estimate shown when it started, in micro-USD; null when there was none. */
    estimateMicroUsd: p.bigint('number').nullable(),
    /** The sum of its AI calls, stored when it ends. */
    costMicroUsd: p.bigint('number').nullable(),
    /** Why a failed run stopped. */
    error: p.text().nullable(),
    startedBy: p.text(),
    startedAt: p.datetime().onCreate(() => new Date()),
    endedAt: p.datetime().nullable(),
  },
});
