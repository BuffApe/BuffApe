/**
 * How the after-turn check runs git. Git is found once per turn by its absolute path, searching
 * the studio's `PATH` with the product's folders left out, so a `git.exe` the agent planted in a
 * product folder never runs. Each call gets the agent's own allowed environment (never the
 * studio's) with git-safety.ts's settings: no transport, hooks, fsmonitor, pager, editor or
 * credential helper, no system config, HOME and global config of ape's own. Its repository is
 * pinned with `--git-dir` and `--work-tree` to the real paths noted before the turn. No untracked
 * cache, no split index (no shared index file touched through a link), no replace refs.
 */
import { spawn, spawnSync } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join, relative } from 'node:path';
import { safeGitArgs, safeGitEnv } from '../../git-safety.ts';

const WINDOWS = process.platform === 'win32';

/** Git's absolute path and the agent's allowed environment, kept in the note. */
export interface GitFound {
  exe: string;
  env: Record<string, string>;
}

/** A git ready to run. */
export type GitTool = GitFound;

/** Where a call runs: a folder, and the repository pinned to the noted real paths. */
export interface Repo {
  tool: GitTool;
  cwd: string;
  gitDir?: string;
  top?: string;
}

const inside = (path: string, folder: string) => {
  const rel = relative(folder, path);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
};
const same = (path: string) => (WINDOWS ? path.toLowerCase() : path);

/** Git's absolute path, from `PATH` with every folder inside `products` left out. */
export function findGitSync(products: string[]): string {
  const left = products.map((path) => same(realpathSync.native(path)));
  for (const folder of (process.env.PATH ?? '').split(delimiter)) {
    if (!folder || !isAbsolute(folder)) continue;
    const real = (() => {
      try {
        return realpathSync.native(folder);
      } catch {
        return undefined;
      }
    })();
    if (!real || left.some((product) => inside(same(real), product))) continue;
    const exe = join(real, WINDOWS ? 'git.exe' : 'git');
    if (statSync(exe, { throwIfNoEntry: false })?.isFile()) return exe;
  }
  throw new Error('git was not found outside the product');
}

export const findGit = async (products: string[]) => findGitSync(products);

/** Git for the check; kept for its callers (git-safety.ts holds what it needs). */
export const openGit = async (found: GitFound): Promise<GitTool> => ({ ...found });
export const closeGit = async (_tool: GitTool) => {};

const safety = (repo: Repo, args: string[]) =>
  safeGitArgs(
    [
      ...['-c', 'core.untrackedCache=false', '-c', 'core.splitIndex=false'],
      ...['--no-optional-locks', '--no-replace-objects'],
      ...(repo.gitDir && repo.top ? ['--git-dir', repo.gitDir, '--work-tree', repo.top] : []),
      ...args,
    ],
    { exe: repo.tool.exe },
  );

export function git(repo: Repo, args: string[], input?: string): Promise<Buffer> {
  return new Promise((done, fail) => {
    const child = spawn(repo.tool.exe, safety(repo, args), {
      cwd: repo.cwd,
      env: safeGitEnv(repo.tool.env, {}, args, repo.tool.exe),
      windowsHide: true,
      timeout: 30_000,
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', fail);
    child.on('close', (code) =>
      code === 0
        ? done(Buffer.concat(out))
        : fail(new Error(`git ${args[0]}: ${Buffer.concat(err).toString('utf8').trim()}`)),
    );
    child.stdin.on('error', () => {}); // a git that exits early closes its input
    child.stdin.end(input ?? '');
  });
}

export const text = async (repo: Repo, args: string[], input?: string) =>
  (await git(repo, args, input)).toString('utf8');

/** `git`, synchronously (the studio's synchronous authority reads). */
export function gitSync(repo: Repo, args: string[], input?: string): Buffer {
  const run = spawnSync(repo.tool.exe, safety(repo, args), {
    cwd: repo.cwd,
    env: safeGitEnv(repo.tool.env, {}, args, repo.tool.exe),
    windowsHide: true,
    timeout: 30_000,
    input: input ?? '',
    maxBuffer: 256 * 1024 * 1024,
  });
  if (run.status === 0) return run.stdout;
  throw new Error(`git ${args[0]}: ${run.stderr?.toString('utf8').trim() ?? run.error?.message}`);
}
