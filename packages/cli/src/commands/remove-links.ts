import { realpathSync } from 'node:fs';
import { lstat, readdir, rmdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { same } from './change-merge-clean.ts';

/** Remove one link or junction itself: `unlink`, or `rmdir` where a folder link needs it. */
async function removeLink(path: string) {
  await unlink(path).catch(() => rmdir(path));
  // Gone, or the removal failed: either way nothing ever reads through it.
  await lstat(path).then(
    () => {
      throw new Error('link kept');
    },
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    },
  );
}

/**
 * Walk the checkout `top` without ever going through a link: each link or junction (a package
 * manager's, or one a check made) is removed as the entry itself, and a folder is entered only
 * when its real path is the checkout's real path plus the same path (SP16's recipe), which also
 * catches a link that a listing calls an ordinary folder. With `all`, every file and folder goes
 * too, but the top `.git` file, which Git removes with its own records. Throws at the first entry
 * that stays or a folder that is not what its path names.
 */
async function walk(top: string, all: boolean): Promise<void> {
  const real = realpathSync.native(top);
  const enter = async (path: string): Promise<void> => {
    if (!same(realpathSync.native(join(top, path)), join(real, path)))
      throw new Error('linked folder');
    const entries = await readdir(join(top, path), { withFileTypes: true });
    await Promise.all(
      entries.map(async (entry) => {
        const inner = join(path, entry.name);
        if (entry.isSymbolicLink()) return removeLink(join(top, inner));
        if (entry.isDirectory()) {
          await enter(inner);
          if (all) await rmdir(join(top, inner));
        } else if (all && (path || entry.name !== '.git')) await unlink(join(top, inner));
      }),
    );
  };
  await enter('');
}

/** Before Git removes a checkout, remove every link and junction in it, as itself. */
export const removeLinks = (top: string) => walk(top, false);

/**
 * Delete what a disposable checkout holds, never through a link, leaving its `.git` file for
 * `git worktree remove`. Node reaches the long paths of a package folder that Git for Windows
 * cannot delete without `core.longpaths`.
 */
export const emptyCheckout = (top: string) => walk(top, true);

/**
 * A checkout's top `node_modules`, emptied and removed without following a link. Nothing happens
 * when it is missing; a link there is removed as itself; a folder whose real path is not its own
 * (a junction a listing calls a folder) throws.
 */
export async function removePackages(top: string): Promise<void> {
  const folder = join(top, 'node_modules');
  const entry = await lstat(folder).catch(() => undefined);
  if (!entry) return;
  if (entry.isSymbolicLink()) return removeLink(folder);
  if (!same(realpathSync.native(folder), join(realpathSync.native(top), 'node_modules')))
    throw new Error('linked folder');
  await walk(folder, true);
  await rmdir(folder);
}
