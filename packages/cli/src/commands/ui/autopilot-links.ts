import { posix } from 'node:path';
import type { MergeGit } from '../change-merge.ts';
import { AutoAsk, autoT } from './autopilot-person.ts';
import { autoProtection } from './autopilot-protection.ts';

/** Inspect committed link targets, including Windows checkouts representing links as files. */
export async function protectAutoLinks(
  root: string,
  cwd: string,
  target: string,
  paths: readonly string[],
  git: MergeGit,
): Promise<void> {
  const tree = await git(cwd, ['ls-tree', '--full-tree', '-r', '-z', target]);
  const links = new Map(
    tree.split('\0').flatMap((entry) => {
      const match = /^120000 blob ([0-9a-f]+)\t([\s\S]+)$/.exec(entry);
      return match ? [[match[2] as string, match[1] as string] as const] : [];
    }),
  );
  for (const file of paths) {
    let path = file;
    const seen = new Set<string>();
    let link = linkedPath(path, links);
    while (link) {
      if (seen.has(link.path) || seen.size >= 16) throw new AutoAsk(autoT('auto.protection'));
      seen.add(link.path);
      const to = await git(cwd, ['cat-file', 'blob', link.blob]);
      if (!to || posix.isAbsolute(to) || /^[a-z]:/i.test(to) || to.includes('\\'))
        throw new AutoAsk(autoT('auto.protection'));
      path = posix.normalize(
        posix.join(posix.dirname(link.path), to, path.slice(link.path.length + 1)),
      );
      if (path === '..' || path.startsWith('../')) throw new AutoAsk(autoT('auto.protection'));
      await autoProtection(root, [path], git);
      link = linkedPath(path, links);
    }
  }
}

function linkedPath(path: string, links: ReadonlyMap<string, string>) {
  const lower = path.toLowerCase();
  for (const [name, blob] of links) {
    const key = name.toLowerCase();
    if (lower === key || lower.startsWith(`${key}/`)) return { path: name, blob };
  }
}
