import type { StudioState, WorkFacts } from '@buffcore/contracts/workbench';
import { readRecord, type StudioRecord } from './autopilot-records.ts';
import { mergeMessage, mergeT, mergeTimeout } from './merge-authority.ts';
import { observeWaiting } from './merge-delegation.ts';
import { branchHeads } from './merge-heads.ts';
import { mergeHeld, mergeHoldPathAsync } from './merge-hold.ts';
import { mainHas } from './merge-observed.ts';
import { asksAgain, isRunning, studioRun } from './merge-record.ts';
import { checkAfterMerge } from './post-merge.ts';
import type { UiRequest } from './routes.ts';

type Merge = NonNullable<WorkFacts['merges']>[number];
const language = () =>
  /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en';
// The server's own language and zone, and the long time style names the zone.
const shown = (at: string) =>
  new Intl.DateTimeFormat(language(), { dateStyle: 'medium', timeStyle: 'long' }).format(
    new Date(at),
  );

/** How long a wait has lasted, in whole minutes under two hours and whole hours after. */
export const waited = (at: string, now = Date.now()) => {
  const minutes = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000));
  return { minutes, hours: minutes < 120 ? 0 : Math.floor(minutes / 60) };
};

/**
 * Git's own "no" (a numeric exit code) is an answer; a Git that did not answer (a timeout, a
 * failed spawn) throws, so the read is unknown rather than a quiet change.
 */
const answered = (read: Promise<boolean>): Promise<boolean> =>
  read.catch((error: { code?: unknown }) => {
    if (typeof error.code === 'number') return false;
    throw error;
  });

/**
 * What the host's merge of each change amounts to, from facts on disk only: nothing here is
 * stored, so a read that is slow or out of order cannot leave a stale copy behind. With the ask's
 * `timeout` (delegation on), a wait past `asksAgain` that main does not hold is marked `again`: an
 * explicit Merge may ask the host once more. A Git read that fails throws.
 */
export async function mergeEntries(
  root: string,
  record: StudioRecord,
  timeout?: number,
  run = studioRun,
): Promise<Merge[]> {
  const heads = await branchHeads(root);
  const entries: Merge[] = [];
  const held =
    record.pending.some((entry) => entry.automatic) && mergeHeld(await mergeHoldPathAsync(root));
  for (const pending of record.pending) {
    const settled = record.outcomes.some(
      (done) => done.change === pending.change && done.head === pending.head,
    );
    if (heads.get(pending.change) !== pending.head || settled) continue;
    // Main holds the head: that is a merge whoever reads, even before a reader with the build
    // right records it. Only the record write and the Snapshot wait for that reader.
    const merged = await answered(mainHas(root, pending.head));
    if (pending.automatic && (merged ? !pending.published : held)) continue;
    entries.push({
      change: pending.change,
      head: pending.head,
      kind: merged ? 'merged' : 'waiting',
      ...(!merged && timeout !== undefined && asksAgain(pending, timeout)
        ? { again: true as const }
        : {}),
      ...(!merged && pending.automatic ? { automatic: true as const } : {}),
      at: pending.askedAt,
      detail: merged
        ? mergeT('ui.merge.observed', { head: pending.head.slice(0, 12) })
        : mergeT('ui.merge.since', { at: shown(pending.askedAt), ...waited(pending.askedAt) }),
    });
  }
  for (const done of record.outcomes) {
    const current = heads.get(done.change) === done.head;
    if (done.kind === 'merged' && (current || (await answered(mainHas(root, done.commit)))))
      entries.push({
        change: done.change,
        head: done.head,
        kind: 'merged',
        at: done.at,
        detail: done.receipt
          ? mergeT('ui.merge.merged', { head: done.head, receipt: done.receipt })
          : mergeT('ui.merge.observed', { head: done.head.slice(0, 12) }),
      });
    else if (done.kind === 'refused' && current && !(await answered(mainHas(root, done.head))))
      entries.push({
        change: done.change,
        head: done.head,
        kind: 'refused',
        at: done.at,
        detail: mergeMessage(done.code),
      });
  }
  // The studio's own merges: a refusal it kept, or one whose studio stopped before it answered
  // (one this process runs now shows as merging, by the lock, and has no entry). It is shown while
  // the branch is at the head that was merged and main does not hold it: a new commit, or a merge
  // made some other way, makes it stale.
  for (const local of record.local) {
    const host = entries.some((entry) => entry.change === local.change);
    if (host || heads.get(local.change) !== local.head || isRunning(root, local.change, run))
      continue;
    if (await answered(mainHas(root, local.head))) continue;
    entries.push({
      change: local.change,
      head: local.head,
      kind: 'refused',
      at: local.at,
      detail: local.detail ?? mergeT('ui.merge.stopped'),
    });
  }
  return entries.sort((a, b) => a.change.localeCompare(b.change));
}

/**
 * A state read only derives the view. The one write it may start is the reconciliation of a merge
 * main now shows: a read never asks the host, and its Snapshot runs after, off this read.
 */
export async function mergeStudio(
  root: string,
  state: StudioState,
  request: Pick<UiRequest, 'identity' | 'merge' | 'mergeTimeoutMs'>,
): Promise<StudioState> {
  const record = readRecord(root);
  // Unknown storage is never shown as a quiet one while a host decides merges.
  if (!record) return request.merge ? { ...state, work: undefined } : state;
  if (!state.work || (!record.pending.length && !record.outcomes.length && !record.local.length))
    return state;
  const viewer = request.identity?.viewer;
  if (viewer && (viewer.rights === 'all' || viewer.rights.includes('build')))
    for (const { change, merged } of await observeWaiting(root))
      void checkAfterMerge(root, merged, undefined, undefined, change).catch(() => undefined);
  const merges = await mergeEntries(
    root,
    readRecord(root) ?? record,
    request.merge ? mergeTimeout(request.mergeTimeoutMs) : undefined,
  ).catch(() => undefined);
  // A Git that did not answer while a wait or an outcome is on file is unknown, never a quiet change.
  if (!merges) return { ...state, work: undefined };
  // `merging` stays the real lock; a wait is only in `merges`, so it holds no other change.
  return { ...state, work: { ...state.work, merges } };
}
