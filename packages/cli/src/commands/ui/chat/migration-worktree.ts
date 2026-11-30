import { realpathSync } from 'node:fs';
import { lstat, realpath } from 'node:fs/promises';
import { isAbsolute, join, parse, relative, sep, toNamespacedPath } from 'node:path';
import { context, defaultMergeTools } from '../../change-merge.ts';
import { MigrationCreateError } from '../../migrate-create-messages.ts';
import { codingWriteDenied } from './permissions.ts';

function within(root: string, path: string): boolean {
  const part = relative(root, path);
  return !isAbsolute(part) && part !== '..' && !part.startsWith(`..${sep}`);
}

export async function migrationWorktree(
  root: string,
  change: string,
  launch: string,
  request: string,
) {
  try {
    const canonical = realpathSync.native;
    const studio = canonical(root);
    const { tree, offset } = await context(studio, change, defaultMergeTools.git);
    const expected = join(studio, '.ape', 'worktrees', change);
    const checkout = canonical(expected);
    if (
      relative(expected, checkout) ||
      relative(checkout, canonical(launch)) ||
      relative(checkout, canonical(tree.path))
    )
      return;
    const product = join(checkout, offset);
    if (!within(checkout, product) || !isAbsolute(request)) return;
    // Compare volumes before resolving a caller-supplied Windows path.
    if (
      parse(toNamespacedPath(request)).root.toLowerCase() !==
      parse(toNamespacedPath(product)).root.toLowerCase()
    )
      return;
    if (!relative(product, canonical(product)) && !relative(product, canonical(request)))
      return checkout;
  } catch {
    return;
  }
}

/** A relative module directory may be new, but no ancestor may redirect a Studio write. */
export async function migrationFolder(root: string, dir: string): Promise<string[]> {
  const parts = dir.split('/');
  if (
    parts.at(-1) !== 'migrations' ||
    codingWriteDenied(dir) ||
    parts.some(
      (part) =>
        !part ||
        /^[. ]+$|[. ]$|[\\:\p{Cc}<>"|?*]|^\.(?:env|git|secrets|ape)/iu.test(part) ||
        /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part),
    )
  )
    throw new MigrationCreateError('migration.create.worktree');
  let path = root;
  for (const part of parts) {
    path = join(path, part);
    const entry = await lstat(path).catch((error) => {
      if (error?.code !== 'ENOENT') throw error;
    });
    if (entry && (!entry.isDirectory() || relative(path, await realpath(path))))
      throw new MigrationCreateError('migration.create.worktree');
  }
  return parts;
}
