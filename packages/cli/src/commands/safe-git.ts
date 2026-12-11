// The one way ape runs git on this computer in a checkout an agent may have written (a change's
// worktree, the merge's own checkout, a catch-up), with git-safety.ts's settings: none of that
// checkout's hooks, no fsmonitor, filter-free reads of content, no transport, no pager, editor or
// credential helper, no system config and only the person's own settings git-safety.ts lists in
// `CARRIED` (name, email, line endings, safe.directory, filters and Git LFS) from their system and
// global config; also no untracked cache, no `diff.relative`, no signing program and no optional
// locks; and no caller GIT_* settings beyond exact linked-worktree trust (a scoped studio turn),
// in which no carried safe.directory trusts anything else. While an agent's turn runs on the
// repository, a call first passes the hold (git-hold.ts).
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { checkHeld, NOWHERE, safeGitArgs, safeGitEnv } from './git-safety.ts';
import { worktreeGitTrust } from './worktree-git-trust.ts';

/** The git ape runs; a later change resolves an absolute one here, and every caller follows. */
export const gitBinary = (): string => 'git';

/** A read that may encounter a missing object in a partial clone must stay local. */
export const localGitEnv = { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' };

export { NOWHERE };

/** `args` with the settings no checkout can override; `hooks` keeps the Save's own. */
export function hostGitArgs(args: readonly string[], hooks = false): string[] {
  return safeGitArgs(
    [
      '--no-optional-locks',
      ...['-c', 'core.untrackedCache=false', '-c', 'diff.relative=false'],
      ...[
        '-c',
        'protocol.ext.allow=never',
        '-c',
        'commit.gpgSign=false',
        '-c',
        'tag.gpgSign=false',
      ],
      ...args,
    ],
    { hooks },
  );
}

/**
 * The environment of git-safety.ts, from this process's without any GIT_* it inherited, plus
 * `extra` (ape's own); with `args`, no attributes from the tree for a command that never reads it.
 */
export function hostGitEnv(
  extra: Record<string, string | undefined> = {},
  args?: readonly string[],
): NodeJS.ProcessEnv {
  // Main's commits as written, never through a `refs/replace` swap.
  return safeGitEnv(process.env, { GIT_NO_REPLACE_OBJECTS: '1', ...extra }, args);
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
  args: readonly string[],
  { maxBuffer = HOST_GIT_MAX_BUFFER, timeout, env }: HostGitOptions,
) => {
  checkHeld(cwd);
  return {
    cwd,
    windowsHide: true,
    maxBuffer,
    ...(timeout ? { timeout } : {}),
    env: hostGitEnv({ ...worktreeGitTrust(cwd), ...env }, args),
  };
};

/** git in `cwd`, as above; resolves with its whole output. */
export async function hostGit(cwd: string, args: readonly string[], options: HostGitOptions = {}) {
  const result = exec(gitBinary(), hostGitArgs(args), spawnOptions(cwd, args, options));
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
    ...spawnOptions(cwd, args, options),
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
    ...spawnOptions(cwd, args, options),
    encoding: 'buffer',
  });
  return stdout;
}

/** The same, as text. */
export const hostGitSync = (cwd: string, args: readonly string[], options: HostGitOptions = {}) =>
  hostGitBytes(cwd, args, options).toString('utf8');
