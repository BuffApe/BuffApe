import type { Chat } from '@buffcore/contracts/workbench';
import { AGENT_TURN } from '../../agent-turn.ts';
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

/**
 * The studio's agent-turn marker, added through `shell_environment_policy.set`, so
 * `inherit = "core"` keeps it. Whether a person's own `include_only` can still drop it is not verified: the CLI's
 * guard (consent-guard.ts) and the MCP tools' own refusal are what remain then.
 */
export const CODEX_TURN_SHELL = `shell_environment_policy.set={${AGENT_TURN}="1"}`;

/**
 * Set worktree trust, the fixture directory and the agent-turn marker through the shell
 * environment policy's `set` (whether a person's own `include_only` can still drop the marker is
 * not verified; see CODEX_TURN_SHELL).
 */
export function codexGitShell(folder: string, product: string, examples?: string): string {
  const env = {
    ...changeWorktreeGit(folder, product),
    ...codexExampleEnv(folder, examples),
    [AGENT_TURN]: '1',
  };
  const entries = Object.entries(env).map(([key, value]) => `${key}=${JSON.stringify(value)}`);
  return `shell_environment_policy.set={${entries.join(',')}}`;
}

export function codexOverrides(
  work: Chat['work'],
  folder: string,
  product = folder,
  examples?: string,
): string[] {
  const shell = inTree(work) ? codexGitShell(folder, product, examples) : CODEX_TURN_SHELL;
  return [
    codexTrust(folder),
    ...codexFilesystem(work, folder, product, examples),
    ...(process.platform === 'win32' ? CODEX_WINDOWS_OVERRIDES : []),
    shell,
  ].flatMap((value) => ['-c', value]);
}
