import { createHash, timingSafeEqual } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { effectiveLevel, mainAgentsRoot } from '../agents-file.ts';
import { type PendingMerge, readRecord } from './autopilot-records.ts';
import { fullSha, mergeHeldCode, mergeT, refusalCode, reservedCode } from './merge-authority.ts';
import { changeHead } from './merge-delegation.ts';
import {
  MergePublicationLockError,
  mergeHoldPath,
  mergePublication,
  publishAutomatic,
} from './merge-hold.ts';
import { mainHas } from './merge-observed.ts';
import { closeRecord, published, settle, withdraw } from './merge-record.ts';

/**
 * The host's later word on a queued Autopilot merge it answered `pending`. `claim` is the
 * `HostMergeInput.claim` the host was given with that ask. The studio's record keeps only its
 * SHA-256, so reading the record does not give it; it names that one ask, never another.
 */
export type HostMergeSettlement = Readonly<{
  change: string;
  head: string;
  claim: string;
  /** `check` writes nothing: whether a `merged` settle would pass the gate now (main aside). */
  outcome: 'merged' | 'not_merged' | 'check';
  code?: string;
}>;
export type HostMergeSettled =
  | { status: 'merged' | 'not_merged' | 'ready' }
  | { status: 'refused'; code: string; detail: string };

const settlement = z.strictObject({
  change: z.string().regex(/^C-\d{3,}$/),
  head: fullSha,
  claim: z.string().min(1).max(200),
  outcome: z.enum(['merged', 'not_merged', 'check']),
  code: refusalCode.optional(),
});
/** The claim matches the ask's hash, compared in constant time. */
const claimed = (pending: PendingMerge, claim: string) => {
  if (!pending.claimHash) return false;
  const given = createHash('sha256').update(claim).digest();
  return timingSafeEqual(given, Buffer.from(pending.claimHash, 'hex'));
};
const modified = (file: string): number => {
  try {
    return statSync(file).mtimeMs;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    return Number.POSITIVE_INFINITY;
  }
};
/**
 * Any edit of `plan/agents.md` or of the hold since the ask ends the claim: the level may have left
 * Autopilot and come back, or a person held merges meanwhile (an ask is never made while held).
 */
const ended = (root: string, path: string, askedAt: string): boolean => {
  const asked = Date.parse(askedAt);
  let agents = Number.POSITIVE_INFINITY;
  try {
    agents = modified(join(mainAgentsRoot(root), 'plan/agents.md')) || agents;
  } catch {
    // An unknown checkout ends the claim.
  }
  return agents > asked || modified(path) > asked;
};
const refused = (code: string): HostMergeSettled => ({
  status: 'refused',
  code,
  detail: mergeT(code === mergeHeldCode ? 'ui.merge.settleHeld' : 'ui.merge.settleRefused', {
    code,
  }),
});

/**
 * Settles one waiting Autopilot claim from the host's own process; no HTTP route reaches it. It
 * runs under the same publication gate as `publish`: a held repository, a level other than
 * Autopilot, an edit of `plan/agents.md` or of the hold since the ask (which also withdraws the
 * claim), another change's or head's claim, a withdrawn claim, a moved branch, or (for `merged`)
 * a main without the exact head refuses; a record that cannot be written answers
 * `merge_record_failed`, and a publication lock that stays busy `merge_publication_lock`. A claim
 * that has ended is withdrawn by any settle, so Autopilot asks again. A `merged` settlement records what `publish` records; the studio's next
 * read records the merge and starts its Snapshot, exactly as for a published claim. `check`
 * answers `ready` when a `merged` settle would pass the gate now, and writes nothing.
 */
export async function settleHostMerge(
  root: string,
  input: HostMergeSettlement,
): Promise<HostMergeSettled> {
  const parsed = settlement.safeParse(input);
  if (
    !parsed.success ||
    (parsed.data.outcome === 'not_merged') !== Boolean(parsed.data.code) ||
    (parsed.data.code !== undefined && reservedCode(parsed.data.code))
  )
    return refused('merge_settle_invalid');
  const { change, head, claim, outcome, code } = parsed.data;
  const path = mergeHoldPath(root);
  if (!path) return refused('merge_settle_unknown');
  const pending = readRecord(root)?.pending.find((entry) => entry.change === change);
  if (!pending?.automatic || pending.head !== head || !claimed(pending, claim))
    return refused('merge_settle_unknown');
  if ((await changeHead(root, change).catch(() => undefined)) !== head)
    return refused('merge_settle_unknown');
  // Read again under the lock: the claim still on file and Autopilot unchanged since the ask.
  const onFile = () =>
    readRecord(root)?.pending.some(
      (entry) => entry.revision === pending.revision && entry.head === head,
    ) === true;
  const stale = () =>
    onFile() && (effectiveLevel(root) !== 'auto' || ended(root, path, pending.askedAt));
  const current = () =>
    effectiveLevel(root) === 'auto' && !ended(root, path, pending.askedAt) && onFile();
  // A claim Autopilot no longer stands behind ends here, whatever the host asked: the merge, if
  // any, stays Git's alone, and Autopilot asks again after its next turn.
  const endStale = () =>
    mergePublication(path, async () => {
      if (stale()) await closeRecord(root, withdraw(pending, undefined));
    }).catch(() => undefined);
  try {
    if (outcome !== 'not_merged') {
      const result = await publishAutomatic(path, head, current, async () => {
        if (outcome === 'check') return { status: 'ready' as const };
        if (!(await mainHas(root, head))) return refused('merge_not_observed');
        const recorded = await closeRecord(root, published(pending)).catch(() => false);
        return recorded ? { status: 'merged' as const } : refused('merge_record_failed');
      });
      if ('status' in result) return result;
      await endStale();
      return refused('code' in result && result.code ? result.code : 'merge_settle_unknown');
    }
    const result = await mergePublication(path, async () => {
      if (!current() || (await mainHas(root, head))) return undefined;
      const at = new Date().toISOString();
      const done = await closeRecord(
        root,
        settle(pending, {
          change,
          head,
          at,
          kind: 'refused',
          code: code ?? 'merge_settle_invalid',
        }),
      ).catch(() => false);
      return done ? { status: 'not_merged' as const } : refused('merge_record_failed');
    });
    if (result) return result;
    await endStale();
    return refused('merge_settle_unknown');
  } catch (error) {
    // The publication lock stayed busy: the host asks again later.
    if (error instanceof MergePublicationLockError) return refused('merge_publication_lock');
    throw error;
  }
}
