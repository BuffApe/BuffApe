/**
 * Which repository a folder is in, from its `.git` links alone, without running git: the checkout's
 * top (the nearest folder holding `.git`) and the repository's common git folder (a linked
 * worktree's `.git` file leads to its own folder, whose `commondir` names the common one), as real
 * paths. The studio keys an ACP turn's pin and an unfinished check's block by the common folder
 * (acp-hold.ts), so a change worktree's path and a product subfolder find them as the product's
 * root does. A `.git` that is neither a folder nor a file with a `gitdir:` line finds none.
 */
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export interface Checkout {
  top: string;
  gitDir: string;
}

const text = (path: string) => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
};

/** The checkout `folder` is in, and its repository's common git folder; undefined when none. */
export function checkoutOf(folder: string): Checkout | undefined {
  let dir: string;
  try {
    dir = realpathSync.native(folder);
  } catch {
    return undefined;
  }
  for (;;) {
    const link = join(dir, '.git');
    const found = lstatSync(link, { throwIfNoEntry: false });
    if (found?.isDirectory()) return { top: dir, gitDir: realpathSync.native(link) };
    if (found) {
      const line = found.isFile() ? /^gitdir: (.+)$/m.exec(text(link) ?? '') : null;
      if (!line) return undefined;
      try {
        const own = realpathSync.native(resolve(dir, (line[1] as string).trim()));
        const common = text(join(own, 'commondir'))?.trim();
        return { top: dir, gitDir: common ? realpathSync.native(resolve(own, common)) : own };
      } catch {
        return undefined;
      }
    }
    if (dirname(dir) === dir) return undefined;
    dir = dirname(dir);
  }
}
