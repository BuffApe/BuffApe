// What a version's source must prove besides the review gate: the snapshot says it was taken from
// saved work, and the design hash and sample data model it carries are what the commit being
// recorded gives. They are derived again from a clean copy of that commit (`record-look-copy.ts`
// says what the child reads from where), in a fresh child: a separate process, not a sandbox. It
// runs with the person's own rights, so the commit's code can write wherever they can. Record does
// not render again: screenshots made on purpose from unsaved screen code, under a hand-written
// report, are not caught here.
import { createHash } from 'node:crypto';
import { ApprovalRefusal } from '../approval-rules.ts';
import type { DataModel } from './data-model.ts';
import { t } from './messages.ts';
import { type CleanCopy, cleanCopy, loadedFromCopy, removeCopy } from './record-look-copy.ts';
import { deriveLook, LOOK_LIMITS, lookDebug } from './record-look-read.ts';
import type { SnapshotReport } from './report.ts';
import { requireReusedScenes } from './snapshot-reuse.ts';

/** A snapshot that does not say it was taken from saved work (an older one says nothing). */
export class UnsavedSnapshot extends ApprovalRefusal {}

export function requireSavedSnapshot(report: SnapshotReport): void {
  if (report.dirty !== false) throw new UnsavedSnapshot(t('prototype.dirtySnapshot'));
}

/**
 * Approval's side: the rule applies at record time, so a version whose report says nothing (one
 * recorded before the flag) stays approvable; only a report that says `dirty: true` is refused.
 */
export function refuseUnsavedVersion(root: string, report: () => SnapshotReport): void {
  let saved: SnapshotReport;
  try {
    saved = report();
  } catch {
    return;
  }
  if (saved.dirty === true) throw new UnsavedSnapshot(t('prototype.dirtySnapshot'));
  requireReusedScenes(root, saved, true);
}

/** The look `commit` gives, read in its clean copy; the copy is gone (or link-free) when this returns. */
async function lookAt(root: string, commit: string, limits: typeof LOOK_LIMITS) {
  let copy: CleanCopy;
  try {
    copy = await cleanCopy(root, commit);
  } catch (error) {
    return lookDebug() ? `the copy: ${String(error)}` : '';
  }
  try {
    const look = await deriveLook(copy.product, limits);
    return typeof look === 'string'
      ? look
      : { ...look, fromCopy: loadedFromCopy(copy, look.loaded) };
  } finally {
    await removeCopy(copy.dir);
  }
}

/**
 * Refuse a snapshot whose design hash or data model is not what `commit` gives. The model is
 * compared whole, so sample data must give the same values every time (the sentence says so).
 */
export async function requireSavedLook(
  root: string,
  commit: string,
  report: SnapshotReport,
  model: DataModel,
  limits = LOOK_LIMITS,
): Promise<void> {
  const look = await lookAt(root, commit, limits);
  if (typeof look === 'string')
    throw new ApprovalRefusal(`${t('prototype.lookUnread')}${look ? ` [${look}]` : ''}`);
  const data = createHash('sha256').update(JSON.stringify(model)).digest('hex');
  if (look.design !== (report.design ?? '') || look.data !== data || !look.fromCopy)
    throw new ApprovalRefusal(t('prototype.lookMismatch'));
  // A report of other scenes than the commit has (some missing, some it no longer has) did not finish.
  // An empty scene list is not compared: a report always lists scenes, so it cannot describe one.
  const drawn = new Set((report.scenes ?? []).map((scene) => scene.key));
  if (
    look.scenes?.length &&
    (look.scenes.length !== drawn.size || look.scenes.some((key) => !drawn.has(key)))
  )
    throw new ApprovalRefusal(t('prototype.unfinishedSnapshot'));
}
