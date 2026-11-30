// What a linked worktree's snapshot holds while it runs: its worktree's own lock (one snapshot per
// change, across studios and terminals) and one of two slots in the repository (the computer's
// limit). Main's runs take neither: they never wait for a worktree's, and are never refused by one.
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { hostGitSync } from '../safe-git.ts';
import { SnapshotBusy, takeSnapshotLock } from '../ui/snapshot-lock.ts';
import { accessDenied } from './access-denied.ts';
import { t } from './messages.ts';
import { SnapshotAccessRefused, SnapshotRefused } from './snapshot-refused.ts';

const SLOTS = 2;

const git = (root: string, args: string[]) => hostGitSync(root, args).trim();

/** This worktree's Git folder and the repository's common one: where the lock files live. */
export function gitFolders(root: string) {
  return {
    worktree: realpathSync.native(git(root, ['rev-parse', '--absolute-git-dir'])),
    common: realpathSync.native(
      git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']),
    ),
  };
}

export const worktreeLock = (root: string) => join(gitFolders(root).worktree, 'ape-snapshot.lock');
export const slotLock = (root: string, slot: number) =>
  join(gitFolders(root).common, `ape-snapshot-slot-${slot}.lock`);

type Take = typeof takeSnapshotLock;
type Lease = Awaited<ReturnType<Take>>;

/**
 * The worktree's lock, then a free slot. Refused in one sentence when the change already has a
 * snapshot running or both slots are taken; nothing stays held then.
 */
export async function takeRunLocks(root: string, take: Take = takeSnapshotLock): Promise<Lease> {
  const own = await take(worktreeLock(root)).catch((error: unknown) => {
    if (accessDenied(error)) throw new SnapshotAccessRefused('prototype.snapshotLockAccess');
    if (error instanceof SnapshotBusy) throw new SnapshotRefused(t('prototype.worktreeBusy'));
    throw error;
  });
  let denied = false;
  for (let slot = 1; slot <= SLOTS; slot++) {
    try {
      const held = await take(slotLock(root, slot));
      return {
        release() {
          held.release();
          own.release();
        },
      };
    } catch (error) {
      if (accessDenied(error)) denied = true;
      else if (!(error instanceof SnapshotBusy)) {
        own.release();
        throw error;
      }
    }
  }
  own.release();
  if (denied) throw new SnapshotAccessRefused('prototype.snapshotLockAccess');
  throw new SnapshotRefused(t('prototype.noSlot'));
}
