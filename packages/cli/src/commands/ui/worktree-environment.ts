import { parseEnv } from 'node:util';
import { hostGitSync } from '../safe-git.ts';
import { worktreeGitTrust } from '../worktree-git-trust.ts';

// Execution plumbing only: no inherited product configuration, credentials, or Node hooks.
const SYSTEM = new Set([
  'PATH',
  'PATHEXT',
  'SYSTEMROOT',
  'WINDIR',
  'COMSPEC',
  'SYSTEMDRIVE',
  'TEMP',
  'TMP',
  'TMPDIR',
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'HOMEDRIVE',
  'HOMEPATH',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TERM',
  'CI',
]);
export const systemSetting = (key: string): boolean => SYSTEM.has(key.toUpperCase());
const git = (root: string, args: string[]) => hostGitSync(root, args).trim();

export function linkedWorktree(root: string): boolean {
  return (
    git(root, ['rev-parse', '--absolute-git-dir']) !==
    git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  );
}

/** Agent-owned checks get only execution plumbing and their own tracked example settings. */
export function worktreeEnvironment(root: string, source: NodeJS.ProcessEnv) {
  let values: NodeJS.ProcessEnv = {};
  try {
    // Read the tracked blob, never an agent-controlled file/link that could point at secrets.
    values = parseEnv(git(root, ['show', ':./.env.example']));
  } catch {
    // An absent example is valid; never fall back to another checkout's environment.
  }
  const system = Object.fromEntries(Object.entries(source).filter(([key]) => systemSetting(key)));
  return { values, source: { ...system, ...worktreeGitTrust(root, source) } };
}
