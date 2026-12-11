/**
 * Where a place really is, and git's own files. The repository is fixed at studio start: its real
 * top folder and its common git folder, never found again from a product folder. Each folder the
 * check writes in is noted by its real path and identity (device and inode, or Windows' file
 * index); a folder swapped for a link or another folder is refused. Git's own files (its config,
 * ignore and attribute rules, every file its config includes, the worktree's link to its
 * repository, grafts, shallow and the commit graph, the hold files) are noted like guarded files
 * and put back before the check runs git at all. An include outside the git folder refuses the
 * turn. The config set (`HELD`, and the includes) is also held between the note and the check
 * (git-hold.ts).
 */
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { holdFiles } from './permissions.ts';
import {
  blocker,
  type Entry,
  linkBelow,
  MISSING,
  putBack,
  readEntry,
  restorable,
  sameEntry,
  stat,
} from './turn-check-files.ts';
import { type GitTool, type Repo, text } from './turn-check-run.ts';

export interface Ident {
  real: string;
  dev: bigint;
  ino: bigint;
}

export async function identify(path: string): Promise<Ident> {
  const real = await realpath(path);
  const found = await lstat(real, { bigint: true });
  return { real, dev: found.dev, ino: found.ino };
}

/** The live name still leads to the same real folder, and that folder is the one noted. */
export async function sameIdent(path: string, id: Ident): Promise<boolean> {
  try {
    const found = await lstat(id.real, { bigint: true });
    return (
      (await realpath(path)) === id.real &&
      found.isDirectory() &&
      !found.isSymbolicLink() &&
      found.dev === id.dev &&
      found.ino === id.ino
    );
  } catch {
    return false;
  }
}

/** One of git's own files, below a noted folder. */
export interface OwnFile {
  root: Ident;
  path: string;
  name: string;
  start: Entry;
  /** Part of the config set studio git calls compare during the turn (git-hold.ts). */
  held?: boolean;
}

const slash = (path: string) => path.split('\\').join('/');
/** Git's redirect and config files, in the repository's folder and in a worktree's own. */
const REDIRECTS = [
  'config',
  'config.worktree',
  'commondir',
  'gitdir',
  'objects/info/alternates',
  'info/exclude',
  'info/attributes',
  // History git reads in place of the commits': grafts, shallow and the commit graph.
  'info/grafts',
  'shallow',
  'objects/info/commit-graph',
  'objects/info/commit-graphs/commit-graph-chain',
];
const GRAPHS = 'objects/info/commit-graphs';
/** The config set: what git reads its settings, filters and drivers from. */
const HELD = new Set(['config', 'config.worktree', 'info/attributes', 'commondir']);

/**
 * What git locks or writes in a git folder: HEAD, the index, `packed-refs`, the config, their
 * `.lock` paths, and the folders its refs and their logs (with theirs) are written in. Looked at,
 * never put back. Git locks through a link and writes where it leads, and appends to a reflog in
 * place, so a link at, above or below any of them refuses the place, even one that was there at
 * the note; so does a file there with more than one name (a hard link).
 */
const FILES = ['HEAD', 'index', 'packed-refs', 'config'];
const LOCKED = [...FILES, ...FILES.map((file) => `${file}.lock`), 'refs', 'logs'];

/** `path` below `top`, with `/`; undefined when outside it. */
function below(top: string, path: string): string | undefined {
  const rel = relative(top, path);
  return rel.startsWith('..') || isAbsolute(rel) ? undefined : slash(rel);
}

/** The repository fixed at studio start, and where the product lies below its top. */
export interface Fixed {
  /** The paths the studio gave: the real top folder and the common git folder. */
  given: { top: string; gitDir: string };
  top: Ident;
  gitDir: Ident;
  /** The product's folder below the top, with `/`; '' at the top. */
  product: string;
}

/**
 * What makes the fixed repository unsafe to use at all: a top or git folder that no longer is the
 * one noted, or a `.git` (file or folder) between the product and the top.
 */
export async function repoProblems(repo: Fixed): Promise<string[]> {
  for (const key of ['top', 'gitDir'] as const)
    if (!(await sameIdent(repo.given[key], repo[key]))) return [repo.given[key]];
  const parts = repo.product ? repo.product.split('/') : [];
  const found: string[] = [];
  for (let at = parts.length; at > 0; at--) {
    const path = [...parts.slice(0, at), '.git'].join('/');
    if (await stat(join(repo.top.real, path))) found.push(path);
  }
  return found;
}

/** Notes the fixed repository for a product; throws when the turn must not start. */
export async function fixRepo(given: Fixed['given'], root: string): Promise<Fixed> {
  const [top, gitDir] = [await identify(given.top), await identify(given.gitDir)];
  const product = below(top.real, await realpath(root));
  if (product === undefined) throw new Error('the product is outside the repository');
  const repo = { given, top, gitDir, product };
  const problems = await repoProblems(repo);
  // A `commondir` in main's git folder would lead git to another repository.
  if (await stat(join(gitDir.real, 'commondir'))) problems.push('commondir');
  if (problems.length) throw new Error(`the check refuses this repository: ${problems.join(', ')}`);
  return repo;
}

/** A worktree's own git folder: in the fixed repository's `worktrees`, and leading back to it. */
async function worktreeGitDir(repo: Fixed, place: Ident): Promise<Ident> {
  const line = /^gitdir: (.+)$/m.exec(await readFile(join(place.real, '.git'), 'utf8'));
  if (!line) throw new Error('the worktree has no git folder');
  const own = await identify(resolve(place.real, (line[1] as string).trim()));
  const common = (await readFile(join(own.real, 'commondir'), 'utf8')).trim();
  if (
    below(repo.top.real, place.real) === undefined ||
    dirname(own.real) !== join(repo.gitDir.real, 'worktrees') ||
    (await realpath(resolve(own.real, common))) !== repo.gitDir.real
  )
    throw new Error('the worktree is not in the fixed repository');
  return own;
}

/**
 * Git's own files for a place: the repository's in main (with the hold files), or the worktree's
 * own folder in git's, and a `.git` file at the place's top; and what git locks or writes there
 * (`trees`, `LOCKED`). Also says where the place lies below the top, and the real paths every
 * later git call is pinned to.
 */
export async function noteOwn(repo: Fixed, place: Ident, main: boolean, tool: GitTool) {
  const gitDir = main ? repo.gitDir : await worktreeGitDir(repo, place);
  const top = main ? repo.top : place;
  const noted = async (at: Ident, path: string): Promise<OwnFile> => {
    const name = slash(relative(repo.top.real, join(at.real, path)));
    return { root: at, path, name, start: await readEntry(join(at.real, path)) };
  };
  const files: OwnFile[] = [];
  const graphs = await readdir(join(gitDir.real, GRAPHS)).catch(() => []);
  for (const path of [...REDIRECTS, ...(main ? holdFiles : [])])
    files.push({ ...(await noted(gitDir, path)), held: HELD.has(path) });
  for (const graph of graphs.filter((name) => name.endsWith('.graph')))
    files.push(await noted(gitDir, `${GRAPHS}/${graph}`));
  // Every file the config includes, and theirs: inside the common git folder only.
  const pin = { gitDir: gitDir.real, top: top.real };
  for (const config of files.filter((file) => /^config(\.worktree)?$/.test(file.path)))
    for (const path of await includes({ tool, cwd: place.real, ...pin }, repo.gitDir.real, config))
      files.push({ ...(await noted(repo.gitDir, path)), held: true });
  // A worktree's link file, or a separate git folder's.
  if ((await readEntry(join(top.real, '.git'))).kind !== 'dir')
    files.push(await noted(top, '.git'));
  const trees: OwnFile[] = [];
  for (const path of LOCKED) trees.push(await noted(gitDir, path));
  const prefix = main && repo.product ? `${repo.product}/` : '';
  return { prefix, own: files, trees, pin };
}

/**
 * The files `config` includes (`include.path`, `includeIf.*.path`) and theirs, below `gitDir`
 * with `/`. Throws on one outside it (`~` included): then the turn must not start.
 */
async function includes(repo: Repo, gitDir: string, config: OwnFile, depth = 0) {
  const file = join(config.root.real, config.path);
  const args = ['config', '--file', file, '--no-includes', '-z', '--get-regexp'];
  const out = await text(repo, [...args, '^include(if\\..*)?\\.path$']).catch(() => '');
  const found: string[] = [];
  for (const item of out.split('\0').filter((line) => line.includes('\n'))) {
    const value = item.slice(item.indexOf('\n') + 1);
    const path = /^(~|%\()/.test(value) ? undefined : below(gitDir, resolve(dirname(file), value));
    if (path === undefined || depth > 8)
      throw new Error(`an include outside the git folder: ${value}`);
    const root = { ...config.root, real: gitDir };
    found.push(path, ...(await includes(repo, gitDir, { ...config, root, path }, depth + 1)));
  }
  return found;
}

/** The config set's files, by absolute path: what studio git calls compare during the turn. */
export const heldFiles = (own: OwnFile[]) =>
  own.filter((file) => file.held).map((file) => join(file.root.real, file.path));

/**
 * What looks wrong about git's own files and what git writes (`locked`): a moved folder, a link
 * above, at or below one, or a file at or below one with more than one name. A link at a locked
 * file is refused even when the note had it. Read with `lstat` only, before any git call.
 */
export async function ownProblems(files: OwnFile[], locked: OwnFile[]): Promise<string[]> {
  const problems: string[] = [];
  for (const file of [...files, ...locked]) {
    const { root, path, name } = file;
    const start = locked.includes(file) ? MISSING : file.start;
    if (!(await sameIdent(root.real, root))) problems.push(name);
    else if ((await blocker(root.real, path, start)) || (await linkBelow(root.real, path)))
      problems.push(name);
  }
  return [...new Set(problems)];
}

/** Puts git's own files back; returns their names. Runs before any git call. */
export async function restoreOwn(files: OwnFile[]): Promise<{ undone: string[]; kept: string[] }> {
  const undone: string[] = [];
  const kept: string[] = [];
  for (const file of files) {
    const at = join(file.root.real, file.path);
    if (sameEntry(file.start, await readEntry(at, () => false))) continue;
    if (!restorable(file.start)) kept.push(file.name);
    else {
      await putBack(file.root.real, file.path, file.start);
      undone.push(file.name);
    }
  }
  return { undone, kept };
}
