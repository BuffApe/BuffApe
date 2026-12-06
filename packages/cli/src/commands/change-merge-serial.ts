import { readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { defaultMergeTools, type MergeResult, type MergeTools, refuse } from './change-merge.ts';
import { lockHolder, lockText, mergeLockName, reclaimDeadLock } from './change-merge-lock.ts';
import { recoverTemporary } from './change-merge-temporary.ts';
import { snapshotFailure } from './ui/snapshot-problems.ts';

export async function lockPath(root: string, git = defaultMergeTools.git) {
  return join(
    await git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']),
    mergeLockName,
  );
}
/** Shared across checkouts and studios; a stopped merge's lock waits for the person to remove it. */
export async function mergingChange(root: string): Promise<string | null> {
  try {
    const id = lockHolder(await readFile(await lockPath(root), 'utf8'));
    // An unreadable lock still holds merges (and refusals say where it is), but never blanks the page.
    return /^C-\d{3,}$/.test(id) ? id : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}
type Busy = MergeResult & { ok: false };
export async function locked<T>(
  root: string,
  change: string,
  tools: MergeTools,
  action: () => Promise<T>,
): Promise<T | Busy> {
  if (!/^C-\d{3,}$/.test(change)) return refuse('held', 'change.merge.missing');
  return serialized(root, change, tools, action);
}
/** The one merge queue: whoever holds the lock (a studio change, an outside merge, a release). */
export async function serialized<T>(
  root: string,
  holder: string,
  tools: MergeTools,
  action: () => Promise<T>,
): Promise<T | Busy> {
  const path = await lockPath(root, tools.git);
  try {
    const text = lockText(holder);
    await writeFile(path, text, { flag: 'wx' }).catch(async (error) => {
      if (error?.code !== 'EEXIST') throw error;
      const recovered = await reclaimDeadLock(path, undefined, undefined, (name) =>
        recoverTemporary(root, dirname(path), name, tools.git),
      );
      if (!recovered) throw error;
      await writeFile(path, text, { flag: 'wx' });
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      return {
        ok: false,
        reason: 'busy',
        diagnostics: snapshotFailure(root, [], {
          sentence: lockHolder(await readFile(path, 'utf8').catch(() => '')).startsWith('release')
            ? 'change.merge.releasing'
            : 'change.merge.locked',
        }),
      };
    }
    throw error;
  }
  try {
    return await action();
  } finally {
    await unlink(path);
  }
}
