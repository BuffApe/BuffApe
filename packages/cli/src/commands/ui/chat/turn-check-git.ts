/**
 * The after-turn check's git commands: what changed in a folder, what its index (every stage) and
 * HEAD held, and putting index entries, flags and HEAD back in one call each. Every path is
 * relative to the folder git runs in, which may lie below the repository's top (a product in a
 * monorepo). A path that could lead outside the place refuses it (`refuseBad`). How git runs:
 * turn-check-run.ts.
 */
import { refuseBad } from './turn-check-paths.ts';
import { git, type Repo, text } from './turn-check-run.ts';

/** Every path `git status` names below `cwd`, both sides of a rename included. */
export async function statusPaths(repo: Repo, prefix: string): Promise<Set<string>> {
  const args = [
    'status',
    '--porcelain=v1',
    '-z',
    '--untracked-files=all',
    '--ignore-submodules=all',
  ];
  const out = (await text(repo, [...args, '--', '.'])).split('\0');
  const paths = new Set<string>();
  // Porcelain paths are from the repository's top, whatever the folder.
  const add = (path: string) => path.startsWith(prefix) && paths.add(path.slice(prefix.length));
  for (let index = 0; index < out.length; index++) {
    const item = out[index] as string;
    if (item.length < 4) continue;
    add(item.slice(3));
    if (/[RC]/.test(item.slice(0, 2))) add(out[++index] as string);
  }
  refuseBad(paths);
  return paths;
}

/** HEAD's commit, and the branch it names ('' when detached). */
export async function headOf(repo: Repo): Promise<{ sha?: string; ref: string }> {
  const sha = await text(repo, ['rev-parse', '--verify', '-q', 'HEAD']).catch(() => '');
  const ref = await text(repo, ['symbolic-ref', '-q', 'HEAD']).catch(() => '');
  return { sha: sha.trim() || undefined, ref: ref.trim() };
}

/** Puts HEAD back on its branch, or on its commit when it was detached. */
export const setHead = (repo: Repo, ref: string, sha = '') =>
  git(repo, ref ? ['symbolic-ref', 'HEAD', ref] : ['update-ref', '--no-deref', 'HEAD', sha]);

/**
 * A path's index entries as `--index-info` lines without the path (`mode object stage`, one per
 * stage, `|` between), and its flags: `s` skip-worktree, `a` assume-unchanged.
 */
export interface Indexed {
  entry: string;
  flags: string;
}

export interface Index {
  entries: Map<string, Indexed>;
  /** Paths with an unmerged entry (stage 1 to 3). */
  conflicts: Set<string>;
}

/** The index below `cwd`, every stage, flags and conflicts, in one call. */
export async function readIndex(repo: Repo): Promise<Index> {
  const out = await text(repo, ['ls-files', '--stage', '-v', '-z', '--', '.']);
  const index: Index = { entries: new Map(), conflicts: new Set() };
  for (const item of out.split('\0')) {
    const match = /^(\S) (\d+ [0-9a-f]+ (\d))\t(.*)$/s.exec(item);
    if (!match) continue;
    const [, tag = '', entry = '', stage, path = ''] = match;
    if (stage !== '0') index.conflicts.add(path);
    const had = index.entries.get(path);
    if (had) had.entry += `|${entry}`;
    else {
      const flags = (tag.toUpperCase() === 'S' ? 's' : '') + (tag !== tag.toUpperCase() ? 'a' : '');
      index.entries.set(path, { entry, flags });
    }
  }
  refuseBad(index.entries.keys());
  return index;
}

const ZERO = '0'.repeat(40);

/** Puts index entries back in one call: each path loses every stage, then gets its start ones. */
export async function writeIndex(
  repo: Repo,
  prefix: string,
  entries: [string, string | undefined][],
): Promise<void> {
  if (!entries.length) return;
  // index-info paths are from the top; mode 0 removes the path at every stage
  const lines = entries.flatMap(([path, entry]) =>
    [`0 ${ZERO} 0`, ...(entry?.split('|') ?? [])].map((line) => `${line}\t${prefix}${path}\0`),
  );
  await git(repo, ['update-index', '-z', '--index-info'], lines.join(''));
}

/** Sets or clears a flag on `paths` in one call (`--skip-worktree`, `--no-assume-unchanged`...). */
export async function writeFlags(repo: Repo, option: string[], paths: string[]): Promise<void> {
  if (paths.length)
    await git(repo, ['update-index', ...option, '-z', '--stdin'], `${paths.join('\0')}\0`);
}
