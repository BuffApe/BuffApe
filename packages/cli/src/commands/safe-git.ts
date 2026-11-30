// The one way ape runs git on this computer in a checkout an agent may have written (a change's
// worktree, the merge's own checkout, a catch-up): none of that checkout's hooks, no fsmonitor or
// untracked cache, no `diff.relative`, no `ext::` transport, no signing program, no global
// attributes file, no optional locks, and no caller GIT_* settings beyond exact linked-worktree
// trust (a scoped studio turn). The repository's own `.git/config` (and a
// `config.worktree`) is still read, with every filter, merge driver or other setting in it: this
// holds only while no agent can write `.git` (WORKBENCH.md says what is still owed).
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { worktreeGitTrust } from './worktree-git-trust.ts';

/** The git ape runs; a later change resolves an absolute one here, and every caller follows. */
export const gitBinary = (): string => 'git';

/** A read that may encounter a missing object in a partial clone must stay local. */
export const localGitEnv = { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '' };

/**
 * A path under which nothing can exist, for the hooks folder and the global attributes file. On
 * POSIX, `/dev/null` (a device, no folder). Git for Windows reads `/dev/null/pre-commit` as
 * `\dev\null\pre-commit` on the current drive, a folder any account may create, so there it is
 * this Node's own executable with its drive letter: a file, so `node.exe/…/pre-commit` never is.
 */
export const NOWHERE =
  process.platform === 'win32' ? `${process.execPath.replaceAll('\\', '/')}/no-hooks` : '/dev/null';

/** `args` with the settings no checkout can override; `hooks` keeps its hooks (only the Save). */
export function hostGitArgs(args: readonly string[], hooks = false): string[] {
  return [
    '--no-optional-locks',
    ...(hooks ? [] : ['-c', `core.hooksPath=${NOWHERE}`]),
    ...['-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false'],
    ...['-c', 'diff.relative=false', '-c', 'protocol.ext.allow=never'],
    ...['-c', 'commit.gpgSign=false', '-c', 'tag.gpgSign=false'],
    ...['-c', `core.attributesFile=${NOWHERE}`],
    ...args,
  ];
}

/**
 * This process's environment without any GIT_* it inherited, plus `extra` (ape's own). The
 * system's config is still read: only an administrator writes it, and Git for Windows keeps
 * `core.autocrlf` there, so without it every checkout written with it would read as changed.
 */
export function hostGitEnv(extra: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  const kept = Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key));
  return {
    ...Object.fromEntries(kept),
    GIT_TERMINAL_PROMPT: '0',
    // Main's commits as written, never through a `refs/replace` swap.
    GIT_NO_REPLACE_OBJECTS: '1',
    ...extra,
  };
}

interface HostGitOptions {
  maxBuffer?: number;
  timeout?: number;
  env?: Record<string, string | undefined>;
  /** Text for git's standard input. */
  input?: string;
}
const exec = promisify(execFile);
export const HOST_GIT_MAX_BUFFER = 4 * 1024 * 1024;
const spawnOptions = (
  cwd: string,
  { maxBuffer = HOST_GIT_MAX_BUFFER, timeout, env }: HostGitOptions,
) => ({
  cwd,
  windowsHide: true,
  maxBuffer,
  ...(timeout ? { timeout } : {}),
  env: hostGitEnv({ ...worktreeGitTrust(cwd), ...env }),
});

/** git in `cwd`, as above; resolves with its whole output. */
export async function hostGit(cwd: string, args: readonly string[], options: HostGitOptions = {}) {
  const result = exec(gitBinary(), hostGitArgs(args), spawnOptions(cwd, options));
  if (options.input !== undefined) {
    // A Git refusal can close the pipe first. The command's result carries the failure.
    result.child.stdin?.on('error', () => {});
    result.child.stdin?.end(options.input);
  }
  return (await result).stdout;
}

/** The same, synchronously, as bytes (a read that must finish before the next step). */
export function hostGitBytes(cwd: string, args: readonly string[], options: HostGitOptions = {}) {
  return execFileSync(gitBinary(), hostGitArgs(args), {
    ...spawnOptions(cwd, options),
    stdio: 'pipe',
    ...(options.input === undefined ? {} : { input: options.input }),
  });
}

/** The same as bytes, without blocking the event loop (a poll's reads use it). */
export async function hostGitBuffer(
  cwd: string,
  args: readonly string[],
  options: HostGitOptions = {},
) {
  const { stdout } = await exec(gitBinary(), hostGitArgs(args), {
    ...spawnOptions(cwd, options),
    encoding: 'buffer',
  });
  return stdout;
}

/** The same, as text. */
export const hostGitSync = (cwd: string, args: readonly string[], options: HostGitOptions = {}) =>
  hostGitBytes(cwd, args, options).toString('utf8');
