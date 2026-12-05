import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { t } from '../change-merge.en.ts';
import { lockText, mergeLockName, reclaimDeadLock } from '../change-merge-lock.ts';
import { hostGit, hostGitSync, localGitEnv } from '../safe-git.ts';
import { autoT } from './autopilot-person.ts';
import { mergeHeldCode, mergeMessage } from './merge-authority.ts';
import { withdrawWaiting } from './merge-claims.ts';
import { mergeEvent } from './merge-events.ts';
import { mergeHoldName } from './merge-hold-name.ts';

export const heldMerge = (head?: string) => ({
  ok: false as const,
  reason: 'held' as const,
  code: mergeHeldCode,
  detail: autoT('auto.mergeHeld'),
  head,
});

export { mergeHoldName };

/** Both local and hosted Autopilot run the actual write inside this gate. */
export function publishAutomatic<T>(
  path: string,
  head: string,
  current: () => boolean,
  write: () => Promise<T> | T,
) {
  return mergePublication(path, () => {
    if (mergeHeld(path)) return heldMerge(head);
    if (!current())
      return { ok: false as const, reason: 'held' as const, detail: t('change.merge.stopped') };
    return write();
  });
}

/** Each product root seen per hold file: turning the hold on withdraws their waiting claims. */
const holdRoots = new Map<string, Set<string>>();
function known(root: string, common: string): string {
  const path = join(common, mergeHoldName);
  const roots = holdRoots.get(resolve(path)) ?? new Set<string>();
  roots.add(resolve(root));
  holdRoots.set(resolve(path), roots);
  return path;
}

export function mergeHoldPath(root: string): string | undefined {
  try {
    const common = hostGitSync(root, ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      timeout: 10_000,
      env: localGitEnv,
    }).trim();
    if (common) return known(root, common);
  } catch {
    // Git did not identify the repository. Its state cannot grant permission to merge.
  }
}

/** The same path without blocking the event loop (the studio's cached facts). */
export async function mergeHoldPathAsync(root: string): Promise<string | undefined> {
  try {
    const common = (
      await hostGit(root, ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
        timeout: 10_000,
        env: localGitEnv,
      })
    ).trim();
    if (common) return known(root, common);
  } catch {
    // Git did not identify the repository. Its state cannot grant permission to merge.
  }
}

/** The final local gate reads this synchronously so nothing can await between it and the CAS. */
export function mergeHeld(path: string | undefined): boolean {
  return mergeHoldState(path) !== 'off';
}

function mergeHoldState(path: string | undefined): 'on' | 'off' | 'unknown' {
  if (!path) return 'unknown';
  try {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return 'off';
    if (!stat.isFile() || (stat.size !== 3 && stat.size !== 4)) return 'unknown';
    const text = readFileSync(path, 'utf8');
    if (text === 'on\n') return 'on';
    return text === 'off\n' ? 'off' : 'unknown';
  } catch {
    return 'unknown';
  }
}

export class MergePublicationLockError extends Error {
  constructor() {
    super(mergeMessage('merge_publication_lock'));
  }
}

// A scanner can keep our lock file open. A completed transaction can reuse its exact lock.
const completedLocks = new Map<string, string>();

async function releasePublication(lock: string, owner: string): Promise<void> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      rmSync(lock, { force: true });
      return;
    } catch {
      if (attempt < 3) await setTimeout(25 * attempt);
    }
  }
  completedLocks.set(lock, owner);
}

/** Order the switch write against an in-flight ref transaction, never against the merge checks. */
export async function mergePublication<T>(path: string, action: () => Promise<T> | T): Promise<T> {
  const lock = `${path}.lock`;
  const until = Date.now() + 10_000;
  const checkOwnerAt = Date.now() + 1_000;
  let owner = lockText(`autopilot-merge-hold:${randomUUID()}`);
  let contested = false;
  for (;;) {
    try {
      writeFileSync(lock, owner, { flag: 'wx', mode: 0o600 });
      completedLocks.delete(lock);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || Date.now() >= until)
        throw new MergePublicationLockError();
      const completed = completedLocks.get(lock);
      if (completed) {
        try {
          if (readFileSync(lock, 'utf8') === completed) {
            completedLocks.delete(lock);
            owner = completed;
            break;
          }
        } catch (readError) {
          if ((readError as NodeJS.ErrnoException).code !== 'ENOENT')
            throw new MergePublicationLockError();
        }
        completedLocks.delete(lock);
      }
      if (!contested && Date.now() >= checkOwnerAt) {
        contested = true;
        await reclaimDeadLock(lock).catch(() => false);
      }
      await setTimeout(25);
    }
  }
  try {
    return await action();
  } finally {
    await releasePublication(lock, owner);
  }
}

/**
 * Turning the hold on withdraws, under the same lock, the waiting Autopilot claims of every product
 * root this process has seen for the file (a settle also refuses a hold written after its ask).
 */
export async function writeMergeHold(path: string, held: boolean): Promise<void> {
  await mergePublication(path, async () => {
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, held ? 'on\n' : 'off\n', { flag: 'wx', mode: 0o600 });
      renameSync(temporary, path);
      if (held) mergeEvent('hold', path);
    } finally {
      rmSync(temporary, { force: true });
    }
    if (held)
      for (const root of holdRoots.get(resolve(path)) ?? [])
        await withdrawWaiting(root).catch(() => 0);
  });
}

/** Release can come from another studio. Wait without holding the merge or turn reservation. */
export async function waitForMergeHold(
  root: string,
  signal: AbortSignal,
  blocked: () => boolean,
): Promise<boolean> {
  const file = mergeHoldPath(root);
  if (!file) return false;
  const lock = join(dirname(file), mergeLockName);
  let checkAt = 0;
  try {
    for (;;) {
      await setTimeout(250, undefined, { signal, ref: false });
      // An unreadable hold lets the resumed turn give its refusal and end the wait.
      if (blocked() || mergeHoldState(file) === 'on') {
        checkAt = 0;
        continue;
      }
      // Let mergeOne eventually distinguish a busy lock from a dead owner it can recover.
      checkAt ||= Date.now() + 2_000;
      if (Date.now() >= checkAt || !lstatSync(lock, { throwIfNoEntry: false }))
        return !signal.aborted;
    }
  } catch {
    return false;
  }
}
