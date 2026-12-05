import type { MergeResult } from '../change-merge.ts';
import type { MainPublicationCheck } from '../change-merge-delegate.ts';
import { type PendingMerge, readRecord } from './autopilot-records.ts';
import {
  callMerge,
  type HostPublish,
  type MergeContext,
  type MergeFacts,
  mergeHeldCode,
} from './merge-authority.ts';
import { MergePublicationLockError, mergeHeld, publishAutomatic } from './merge-hold.ts';
import { mainHas } from './merge-observed.ts';
import { closeRecord, rememberPublication, withdraw } from './merge-record.ts';

export async function askHost(
  authority: MergeContext,
  facts: MergeFacts,
  signal: AbortSignal | undefined,
  current: () => boolean,
  automatic: { root: string; path: string; claim: PendingMerge; secret: string } | undefined,
  permitted: () => boolean = () => true,
  checkMain?: MainPublicationCheck,
) {
  if (!automatic) return { answer: await callMerge(authority, facts, 'person', signal, current) };
  const { root, path, claim, secret } = automatic;
  const hold = new AbortController();
  let waiting = true;
  let eligible = true;
  let used = false;
  let lockBlocked = false;
  let publicationRefusal: MergeResult | undefined;
  const inspect = () => {
    if (waiting && mergeHeld(path)) hold.abort();
  };
  const publish: HostPublish = async (write) => {
    const available = () =>
      eligible &&
      !used &&
      !hold.signal.aborted &&
      !signal?.aborted &&
      permitted() &&
      readRecord(root)?.pending.some(({ revision }) => revision === claim.revision) === true;
    const result = await publishAutomatic(path, facts.head, available, () => {
      publicationRefusal = checkMain?.(waiting);
      if (publicationRefusal) {
        eligible = false;
        return { status: 'not_merged' as const, code: 'merge_artifact_changed' };
      }
      used = true;
      return write();
    }).catch((error: unknown) => {
      if (!(error instanceof MergePublicationLockError)) throw error;
      lockBlocked = true;
      return { status: 'not_merged' as const, code: 'merge_publication_lock' };
    });
    if ('status' in result) {
      if (publicationRefusal && !waiting) await closeRecord(root, withdraw(claim, undefined));
      if (result.status === 'merged' && result.head === facts.head)
        await rememberPublication(root, claim);
      return result;
    }
    if ('code' in result && result.code === mergeHeldCode) {
      hold.abort();
      if (!waiting && !(await mainHas(root, facts.head)))
        await closeRecord(root, withdraw(claim, undefined));
      return { status: 'not_merged', code: mergeHeldCode };
    }
    return { status: 'not_merged', code: 'merge_artifact_changed' };
  };
  const timer = setInterval(inspect, 50);
  try {
    const ends = signal ? AbortSignal.any([signal, hold.signal]) : hold.signal;
    const answer = await callMerge(authority, facts, publish, ends, current, secret);
    inspect();
    eligible = answer.status === 'pending' && !publicationRefusal;
    return {
      answer:
        lockBlocked && answer.status !== 'merged'
          ? { status: 'not_merged' as const, code: 'merge_publication_lock' }
          : answer,
      withdrawn: hold.signal.aborted,
      publicationRefusal,
    };
  } finally {
    waiting = false;
    clearInterval(timer);
  }
}
