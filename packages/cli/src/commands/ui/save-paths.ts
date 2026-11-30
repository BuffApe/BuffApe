import { lstatSync, realpathSync } from 'node:fs';
import { join, matchesGlob } from 'node:path';
import { isHidden } from '../agents/patterns.ts';
import { same } from '../change-merge-clean.ts';
import { LINKED_SECRETS } from './chat/linked.ts';
import { savePath } from './save-body.ts';
import { t } from './save-messages.ts';

/** Use the studio's existing secret policy, including its linked-source exclusions. */
export function secretSavePath(file: string) {
  const parts = file.toLowerCase().split('/');
  return parts.some((_, at) => {
    const path = parts.slice(0, at + 1).join('/');
    return LINKED_SECRETS.some((pattern) => matchesGlob(path, pattern.toLowerCase()));
  });
}

/** Walk from the checkout so even a metadata read stops at the first link. */
export function savePathReader(root: string) {
  const realRoot = realpathSync.native(root);
  const directories = new Set<string>();
  return (file: string) => {
    if (!savePath.safeParse(file).success) return { linked: true };
    let path = root;
    let expected = realRoot;
    for (const part of file.split('/')) {
      path = join(path, part);
      expected = join(expected, part);
      if (directories.has(path)) continue;
      try {
        const stat = lstatSync(path);
        const linked = stat.isSymbolicLink() || !same(realpathSync.native(path), expected);
        if (linked) return { linked };
        if (stat.isDirectory()) directories.add(path);
      } catch (error) {
        // ENOTDIR means a parent is a file, so this path cannot exist.
        if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return {};
        throw error;
      }
    }
    return {};
  };
}

export function savePathReason(
  root: string,
  files: readonly string[],
  hidden: readonly string[] = [],
) {
  const read = savePathReader(root);
  for (const file of files) {
    if (secretSavePath(file) || isHidden(hidden, file.toLowerCase()))
      return t('ui.save.secret', { file: JSON.stringify(file) });
    if (read(file).linked) return t('ui.save.link', { file: JSON.stringify(file) });
  }
}
