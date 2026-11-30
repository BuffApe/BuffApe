import { copyFile, open, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Git } from './save-git.ts';

/** Keep a terminal add from changing the real index between the Save's read and reset. */
export async function withSaveIndex<T extends { updated?: boolean }>(
  git: Git,
  folder: string,
  sync: (git: Git) => Promise<T>,
) {
  const index = (await git(['rev-parse', '--path-format=absolute', '--git-path', 'index'])).trim();
  const lock = `${index}.lock`;
  const handle = await open(lock, 'wx');
  let published = false;
  try {
    const copy = join(folder, 'real-index');
    await copyFile(index, copy);
    const result = await sync((args, _index, input, maxBuffer) =>
      git(args, copy, input, maxBuffer),
    );
    if (result.updated) {
      await handle.writeFile(await readFile(copy));
      await handle.close();
      await rename(lock, index);
      published = true;
    }
    return result;
  } finally {
    await handle.close().catch(() => {});
    if (!published) await rm(lock, { force: true });
  }
}
