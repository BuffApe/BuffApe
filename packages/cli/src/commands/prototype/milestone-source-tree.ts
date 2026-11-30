import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readObjects } from './milestone-blobs.ts';
import { milestoneGit } from './milestone-git.ts';

/** A file is read only below this size; a larger input is unavailable. */
const MAX_BYTES = 2 * 1024 * 1024;
const LIST = 64 * 1024 * 1024;
const LINKS = new Set(['120000', '160000']);
const list = (root: string, args: string[]) =>
  milestoneGit(root, args, undefined, LIST).toString('utf8').split('\0').filter(Boolean);

type Kind = 'file' | 'link' | undefined;
/** Repository paths of one tree; a `link` (symlink, submodule or folder) is never followed. */
export interface SourceTree {
  paths: readonly string[];
  kind: (path: string) => Kind;
  read: (paths: string[]) => Map<string, string>;
}

/** A commit's tree, or the live checkout (tracked and nonignored files) when `commit` is absent. */
export const sourceTree = (root: string, top: string, commit?: string): SourceTree =>
  commit ? commitTree(root, commit) : liveTree(root, top);

/** Tracked and nonignored files on disk; a symlink in Git's index or on disk is a link. */
function liveTree(root: string, top: string): SourceTree {
  const all = ['-z', '--full-name', '--', ':/'];
  const modes = new Map<string, string>();
  for (const entry of list(root, ['ls-files', '--cached', '-s', ...all])) {
    const tab = entry.indexOf('\t');
    modes.set(entry.slice(tab + 1), entry.slice(0, entry.indexOf(' ')));
  }
  for (const path of list(root, ['ls-files', '--others', '--exclude-standard', ...all]))
    modes.set(path, '100644');
  const kinds = new Map<string, Kind>();
  const kind = (path: string): Kind => {
    if (!modes.has(path)) return undefined;
    if (!kinds.has(path)) {
      const stat = lstatSync(join(top, path), { throwIfNoEntry: false });
      const linked = LINKS.has(modes.get(path) as string) || stat?.isSymbolicLink();
      kinds.set(path, linked ? 'link' : stat?.isFile() ? 'file' : stat ? 'link' : undefined);
    }
    return kinds.get(path);
  };
  return {
    paths: [...modes.keys()],
    kind,
    read: (paths) =>
      new Map(
        paths.map((path) => {
          if (lstatSync(join(top, path)).size > MAX_BYTES) throw new Error('Input too large');
          return [path, readFileSync(join(top, path), 'utf8')];
        }),
      ),
  };
}

function commitTree(root: string, commit: string): SourceTree {
  const entries = new Map<string, { link: boolean; id: string; size: number }>();
  for (const line of list(root, ['ls-tree', '-r', '-z', '-l', '--full-tree', commit])) {
    const match = /^(\d+) \w+ ([0-9a-f]+) +(\d+|-)\t([\s\S]+)$/.exec(line);
    if (!match) throw new Error('Unreadable source tree');
    const [, mode, id, size, path] = match as unknown as string[];
    entries.set(path as string, {
      link: LINKS.has(mode as string),
      id: id as string,
      size: Number(size),
    });
  }
  return {
    paths: [...entries.keys()],
    kind: (path) => {
      const entry = entries.get(path);
      return entry ? (entry.link ? 'link' : 'file') : undefined;
    },
    read: (paths) => {
      const ids = paths.map((path) => entries.get(path) as { id: string; size: number });
      if (ids.some((entry) => entry.size > MAX_BYTES)) throw new Error('Input too large');
      const objects = readObjects(
        root,
        ids.map((entry) => entry.id),
      );
      return new Map(
        paths.map((path, index) => {
          const object = objects.get(ids[index]?.id as string);
          if (object?.kind !== 'blob') throw new Error('Unreadable source blob');
          return [path, object.bytes.toString('utf8')];
        }),
      );
    },
  };
}
