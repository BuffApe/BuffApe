import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Git } from './save-git.ts';

export const treePaths = async (git: Git, before: string, after: string) =>
  (await git(['diff', '--name-only', '--no-renames', '--relative', '-z', before, after]))
    .split('\0')
    .filter(Boolean)
    .sort();
export const samePaths = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((file, i) => file === b[i]);

/** Never pass a directory to add: it would recursively include unreviewed descendants. */
export async function saveTree(
  root: string,
  git: Git,
  head: string,
  files: string[],
  index: string,
) {
  await git(head ? ['read-tree', head] : ['read-tree', '--empty'], index);
  const base = head || (await git(['write-tree'], index)).trim();
  for (const file of files) {
    const stat = await lstat(join(root, file)).catch((error: NodeJS.ErrnoException) => {
      if (!['ENOENT', 'ENOTDIR'].includes(error.code ?? '')) throw error;
      return undefined;
    });
    const gitlink =
      stat?.isDirectory() &&
      (await git(['ls-files', '--stage', '-z', '--', file], index)).startsWith('160000 ');
    await git(
      stat?.isFile() || gitlink
        ? ['add', '-A', '--', file]
        : ['rm', '--cached', '--ignore-unmatch', '--', file],
      index,
    );
  }
  const tree = (await git(['write-tree'], index)).trim();
  return { base, tree };
}

/** Exact selected entries, including mode and merge stages, without reading their contents. */
export async function selectedIndex(git: Git, files: string[]) {
  if (!files.length) return '';
  const batches: string[][] = [];
  let batch: string[] = [];
  let size = 128; // Leave room for the command and quote expansion on Windows.
  for (const file of files) {
    const cost = file.length * 2 + 3;
    if (batch.length && size + cost > 8192) {
      batches.push(batch);
      batch = [];
      size = 128;
    }
    batch.push(file);
    size += cost;
  }
  if (batch.length) batches.push(batch);
  const wanted = new Set(files);
  const entries = new Set<string>();
  for (const paths of batches) {
    for (const entry of (await git(['ls-files', '--stage', '-z', '--', ...paths])).split('\0')) {
      if (wanted.has(entry.slice(entry.indexOf('\t') + 1))) entries.add(entry);
    }
  }
  return [...entries].sort().join('\0');
}
