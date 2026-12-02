import type { Chat } from '@buffcore/contracts/workbench';
import { changeWorktreeGit } from '../../worktree-git-trust.ts';
import { codexExampleEnv } from './codex-examples.ts';
import { codexFilesystem, codexTrust } from './codex-permissions.ts';
import { inTree } from './permissions.ts';

// An extended Windows path can use 32,767 UTF-16 code units. Every directory and its separator
// consume at least two; a lower, arbitrary scan limit could miss a path the existing globs deny.
export const CODEX_WINDOWS_OVERRIDES = [
  'permissions.ape.filesystem.glob_scan_max_depth=16384',
  'allow_login_shell=false',
];

/** Set worktree trust and the fixture directory after Codex filters the shell environment. */
export function codexGitShell(
  folder: string,
  product: string,
  examples?: string,
): string | undefined {
  const env = {
    ...changeWorktreeGit(folder, product),
    ...codexExampleEnv(folder, examples),
  };
  if (!Object.keys(env).length) return;
  const entries = Object.entries(env).map(([key, value]) => `${key}=${JSON.stringify(value)}`);
  return `shell_environment_policy.set={${entries.join(',')}}`;
}

export function codexOverrides(
  work: Chat['work'],
  folder: string,
  product = folder,
  examples?: string,
): string[] {
  const git = inTree(work) && codexGitShell(folder, product, examples);
  return [
    codexTrust(folder),
    ...codexFilesystem(work, folder, product, examples),
    ...(process.platform === 'win32' ? CODEX_WINDOWS_OVERRIDES : []),
    ...(git ? [git] : []),
  ].flatMap((value) => ['-c', value]);
}
