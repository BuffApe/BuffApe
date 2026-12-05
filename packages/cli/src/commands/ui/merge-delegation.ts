import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { defaultMergeTools, locked, type MergeResult, type MergeTools } from '../change-merge.ts';
import type { MainPublicationCheck } from '../change-merge-delegate.ts';
import {
  type MergeOutcome,
  type PendingMerge,
  readRecord,
  updateRecord,
} from './autopilot-records.ts';
import {
  type MergeContext,
  type MergeFacts,
  mergeRefusal,
  mergeWaiting,
} from './merge-authority.ts';
import { heldMerge, mergeHeld, mergeHoldPath, mergePublication } from './merge-hold.ts';
import { isAncestor, mainHas, observedGit, observeMain, observeMerge } from './merge-observed.ts';
import { askHost } from './merge-publish-host.ts';
import { ask, asksAgain, closeRecord, hostPublished, settle, withdraw } from './merge-record.ts';

/** The change's one branch head; several branches or none is unknown, never a guess. */
export async function changeHead(root: string, change: string): Promise<string> {
  const heads = (
    await observedGit(root, [
      'for-each-ref',
      '--format=%(objectname)',
      `refs/heads/change/${change}-*`,
    ])
  ).split('\n');
  if (heads.length !== 1 || !heads[0]) throw new Error('merge_head_unknown');
  return heads[0];
}

/**
 * The host's open question for this change, if it is about the branch as it is now. A pending
 * record for an older head is not shown. Unknown storage fails closed when delegation is on.
 * With `again` (an explicit Merge, and the ask's timeout), a wait older than `asksAgain` that main
 * does not hold is no longer reported: that Merge may ask the host once more.
 */
export async function waitingMerge(
  root: string,
  change: string,
  required = true,
  again?: number,
  person = false,
): Promise<PendingMerge | undefined> {
  const record = readRecord(root);
  if (!record) {
    if (required) throw new Error('autopilot_record_unknown');
    return;
  }
  const pending = record.pending.find((entry) => entry.change === change);
  if (!pending) return;
  // Without delegation an unknown branch is only an unmergeable change, not this record's concern.
  const head = await changeHead(root, change).catch((error) => {
    if (required) throw error;
  });
  if (pending.head !== head) return;
  if (person && pending.automatic) {
    const path = mergeHoldPath(root);
    if (path && mergeHeld(path)) {
      const withdrawn = await mergePublication(path, async () => {
        if (!mergeHeld(path) || (await mainHas(root, pending.head))) return false;
        await closeRecord(root, withdraw(pending, undefined));
        return true;
      });
      if (withdrawn) return;
    }
  }
  if (again === undefined || !asksAgain(pending, again)) return pending;
  return (await mainHas(root, pending.head)) ? pending : undefined;
}

const outcome = (claim: PendingMerge, result: MergeResult): MergeOutcome => {
  const base = { change: claim.change, head: claim.head, at: new Date().toISOString() };
  return result.ok
    ? { ...base, kind: 'merged', commit: result.commit, receipt: result.receipt }
    : { ...base, kind: 'refused', code: result.code ?? 'merge_authority_error' };
};

/**
 * Under the merge lock: main, as this merge read it, already holds the head. Asking again would
 * only erase the wait or lose the host's receipt; the next read records or shows the merge. A
 * merge on record counts only through that: a person who rewinds main has undone it, and a record
 * whose commit Git no longer has is not consulted.
 */
const alreadyMerged = (root: string, facts: MergeFacts): Promise<boolean> =>
  isAncestor(root, facts.head, facts.base);

/** The claim is saved before the host is called, so a click while it is open is held. */
async function requestMerge(
  root: string,
  authority: MergeContext,
  facts: MergeFacts,
  signal: AbortSignal | undefined,
  saw: PendingMerge | undefined,
  current: () => boolean,
  artifact: () => boolean,
  previous: MergeOutcome | undefined,
  holdFile?: string,
  checkMain?: MainPublicationCheck,
): Promise<MergeResult> {
  if (await alreadyMerged(root, facts)) return mergeWaiting();
  // Autopilot's ask names itself to the host with a secret; the record keeps only its hash.
  const secret = holdFile ? randomBytes(32).toString('base64url') : undefined;
  const claim: PendingMerge = {
    change: facts.change,
    head: facts.head,
    askedAt: new Date().toISOString(),
    revision: randomUUID(),
    // The base this merge verified, not a fresh read: a host merge landing meanwhile must not become
    // the claim's main, or the wait could never be observed (currentMerge checks main again).
    main: facts.base,
    ...(secret && {
      automatic: true as const,
      claimHash: createHash('sha256').update(secret).digest('hex'),
    }),
  };
  if (holdFile && mergeHeld(holdFile)) return heldMerge(facts.head);
  if (!updateRecord(root, ask(saw, claim))) return mergeWaiting();
  const { answer, withdrawn, publicationRefusal } = current()
    ? await askHost(
        authority,
        facts,
        signal,
        () => current() && artifact() && current() && !(holdFile && mergeHeld(holdFile)),
        holdFile && secret ? { root, path: holdFile, claim, secret } : undefined,
        current,
        checkMain,
      )
    : { answer: { status: 'not_merged', code: 'merge_artifact_changed' } as const };
  if (withdrawn && answer.status !== 'merged') {
    try {
      if (await mainHas(root, facts.head)) return mergeWaiting();
      await closeRecord(root, withdraw(claim, previous));
    } catch {
      return mergeRefusal('merge_record_failed');
    }
    return heldMerge(facts.head);
  }
  if (publicationRefusal && !signal?.aborted && current()) {
    if (!(await closeRecord(root, withdraw(claim, previous)).catch(() => false)))
      return mergeRefusal('merge_record_failed');
    return publicationRefusal;
  }
  if (answer.status === 'pending' && !signal?.aborted) return mergeWaiting();
  // Stop, level and cancellation count after the host's last await, not before it.
  const observed = await observeMerge(
    root,
    facts,
    signal?.aborted || !current()
      ? { status: 'not_merged', code: 'merge_authority_error' }
      : answer,
  );
  try {
    // A refusal while main holds the head is not a refusal: the next read observes the merge.
    if (observed.ok || !(await mainHas(root, facts.head)))
      await closeRecord(root, settle(claim, outcome(claim, observed)));
  } catch {
    // A merge Git shows stays a merge and the next read reconciles it. A refusal that could not
    // be recorded is not reported as the host's: the wait is still on file, so say so.
    if (observed.ok) return observed;
    return mergeRefusal('merge_record_failed');
  }
  return observed;
}

export function delegatedTools(
  root: string,
  tools: MergeTools,
  authority?: MergeContext,
  signal?: AbortSignal,
  current: () => boolean = () => true,
  again = false,
  holdFile?: string,
): MergeTools {
  if (!authority) return tools;
  return {
    ...tools,
    delegate: (facts, artifact, checkMain) => {
      const record = readRecord(root);
      if (!record) throw new Error('autopilot_record_unknown');
      const saw = record.pending.find((entry) => entry.change === facts.change);
      const paused = again && saw?.automatic && mergeHeld(mergeHoldPath(root));
      // `again` is only for a person's own Merge click, never for a poll or an automatic merge.
      return saw?.head === facts.head && !paused && !(again && asksAgain(saw, authority.timeout))
        ? Promise.resolve(mergeWaiting())
        : requestMerge(
            root,
            authority,
            facts,
            signal,
            saw,
            current,
            artifact,
            record.outcomes.find((entry) => entry.change === facts.change),
            holdFile,
            checkMain,
          );
    },
  };
}

/** Main holds the head the host was asked about: keep the merge and end the wait, once. */
async function observeOne(root: string, pending: PendingMerge): Promise<MergeResult | undefined> {
  if (
    (pending.automatic && !hostPublished(pending)) ||
    pending.head !== (await changeHead(root, pending.change)) ||
    !(await mainHas(root, pending.head))
  )
    return;
  const result = await locked(
    root,
    pending.change,
    defaultMergeTools,
    async (): Promise<MergeResult> => {
      const seen = await observeMain(root, pending.head, pending.main);
      if (!seen) return mergeRefusal('merge_not_observed');
      const merged: MergeResult = { ok: true, commit: seen.main, head: pending.head };
      return updateRecord(root, settle(pending, outcome(pending, merged)))
        ? merged
        : mergeRefusal('merge_artifact_changed');
    },
  );
  return result.ok ? result : undefined;
}

/** Reads only; it writes when Git shows a merge no one has recorded, and never calls the host. */
export async function observeWaiting(
  root: string,
): Promise<{ change: string; merged: MergeResult }[]> {
  const found: { change: string; merged: MergeResult }[] = [];
  for (const pending of readRecord(root)?.pending ?? []) {
    const merged = await observeOne(root, pending).catch(() => undefined);
    if (merged) found.push({ change: pending.change, merged });
  }
  return found;
}
