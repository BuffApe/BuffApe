import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import {
  cleanLine,
  localKept,
  type MergeOutcome,
  type PendingMerge,
  type StudioRecord,
  updateRecord,
} from './autopilot-records.ts';

/** Only the most recent outcomes are kept; an older one has been read or is long settled. */
const kept = 10;
const without = <T extends { change: string }>(list: readonly T[], change: string): T[] =>
  list.filter((entry) => entry.change !== change);
/** The wait that closes a refusal may outlast the ask itself by this much (see `closeRecord`). */
export const closingWait = 12_000;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/**
 * The write that ends a wait must not be lost to a lock someone else holds: it tries again past
 * the lock's stale window, pausing between tries so the server keeps answering. Any other failure
 * is final.
 */
export async function closeRecord(
  root: string,
  apply: Parameters<typeof updateRecord>[1],
  window = closingWait,
): Promise<boolean> {
  const until = Date.now() + window;
  for (;;) {
    try {
      return updateRecord(root, apply, 0);
    } catch (error) {
      if ((error as Error).message !== 'autopilot_record_busy' || Date.now() >= until) throw error;
      await pause(100);
    }
  }
}

/**
 * A wait with no outcome older than the ask's timeout plus the closing wait is one whose answer
 * never reached the record (a lost write, a restart, a killed server): an explicit Merge may ask
 * the host again. Derived from the pending's own time and the existing timeout; nothing is stored.
 */
export const asksAgain = (pending: PendingMerge, timeout: number, now = Date.now()): boolean =>
  now - Date.parse(pending.askedAt) > timeout + closingWait;

const same = (a: PendingMerge | undefined, b: PendingMerge | undefined) =>
  a?.head === b?.head && a?.revision === b?.revision;

/**
 * Compare-then-write, for `updateRecord`: each function compares what its caller saw with what the
 * file holds now and returns undefined (no write) when they differ, so a stale caller does nothing.
 */
export const ask =
  (saw: PendingMerge | undefined, claim: PendingMerge) =>
  (record: StudioRecord): StudioRecord | undefined =>
    same(
      record.pending.find((entry) => entry.change === claim.change),
      saw,
    )
      ? {
          ...record,
          pending: [...without(record.pending, claim.change), claim],
          outcomes: without(record.outcomes, claim.change),
        }
      : undefined;

/** A queued automatic result is observable only after its guarded write returned success. */
export const published =
  (claim: PendingMerge) =>
  (record: StudioRecord): StudioRecord | undefined =>
    record.pending.some((entry) => same(entry, claim))
      ? {
          ...record,
          pending: record.pending.map((entry) =>
            same(entry, claim) ? { ...entry, published: true } : entry,
          ),
        }
      : undefined;

// Keep recent successful writes observable in this process if the record file is blocked.
const unrecorded = new Set<string>();
export const hostPublished = (claim: PendingMerge): boolean =>
  claim.published === true || unrecorded.has(claim.revision);

export async function rememberPublication(root: string, claim: PendingMerge): Promise<void> {
  try {
    await closeRecord(root, published(claim));
  } catch {
    const oldest = unrecorded.values().next().value;
    if (unrecorded.size >= kept && oldest) unrecorded.delete(oldest);
    unrecorded.add(claim.revision);
  }
}

/** Ends the wait this claim started and keeps what became of it; never touches another head's. */
export const settle =
  (claim: PendingMerge, outcome: MergeOutcome) =>
  (record: StudioRecord): StudioRecord | undefined =>
    same(
      record.pending.find((entry) => entry.change === claim.change),
      claim,
    )
      ? {
          ...record,
          pending: without(record.pending, claim.change),
          outcomes: [...without(record.outcomes, claim.change), outcome].slice(-kept),
        }
      : undefined;

/** Withdraw only this ask and keep the outcome that it displaced. */
export const withdraw =
  (claim: PendingMerge, previous: MergeOutcome | undefined) =>
  (record: StudioRecord): StudioRecord | undefined =>
    same(
      record.pending.find((entry) => entry.change === claim.change),
      claim,
    )
      ? {
          ...record,
          pending: without(record.pending, claim.change),
          outcomes: previous ? [...record.outcomes, previous].slice(-kept) : record.outcomes,
        }
      : undefined;

/** Names this studio process: a merge it started is live only while its own run reads the record. */
export const studioRun: string = randomUUID();
const otherChanges = (record: StudioRecord, change: string) =>
  record.local.filter((entry) => entry.change !== change);
/** The merges this process is running now: what stops a second one, whatever the record says. */
const running = new Set<string>();
const keyOf = (root: string, change: string, run: string) => [run, resolve(root), change].join('|');
/** Live means this process is running it now; a record of its own that is not running ended unanswered. */
export const isRunning = (root: string, change: string, run = studioRun): boolean =>
  running.has(keyOf(root, change, run));

/**
 * Claims the change for a merge this studio starts: false when this process is already merging
 * it (one merge per change at a time; another studio is held by the merge lock). The record keeps
 * the branch `head` being merged, and is replaced: a refusal, or one a stopped studio left, ends
 * with this new merge. A record that cannot be written never stops a merge.
 */
export function beginLocalMerge(
  root: string,
  change: string,
  head: string | null | undefined,
  run = studioRun,
): boolean {
  const key = keyOf(root, change, run);
  if (running.has(key)) return false;
  running.add(key);
  if (!head) return true;
  try {
    updateRecord(root, (record) => ({
      ...record,
      local: [
        ...otherChanges(record, change),
        { change, head, at: new Date().toISOString(), run },
      ].slice(-localKept),
    }));
  } catch {
    // Unknown storage: the merge goes on, its answer only reaches this page.
  }
  return true;
}

/** Keeps a refusal's line for a page that reloaded; a merge that did not refuse leaves nothing. */
export function endLocalMerge(root: string, change: string, run = studioRun, detail?: string) {
  running.delete(keyOf(root, change, run));
  try {
    updateRecord(root, (record) => {
      const mine = record.local.find((entry) => entry.change === change);
      if (mine?.run !== run) return undefined;
      return {
        ...record,
        local: [
          ...otherChanges(record, change),
          ...(detail === undefined ? [] : [{ ...mine, detail: cleanLine(detail) }]),
        ],
      };
    });
  } catch {
    // A page that stays open has the answer; one that reloads shows what git shows.
  }
}
