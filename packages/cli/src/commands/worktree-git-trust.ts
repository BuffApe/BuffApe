import { lstatSync, realpathSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

const CHANGE_PATH = /(?:^|\/)\.ape\/worktrees\/C-\d{3,}$/;

/** Git for Windows compares the canonical repository root using forward slashes. */
function linkedRoot(folder: string): string | undefined {
  try {
    for (let dir = realpathSync.native(folder); ; dir = dirname(dir)) {
      const marker = lstatSync(join(dir, '.git'), { throwIfNoEntry: false });
      if (marker) {
        const path = dir.replaceAll(sep, '/');
        return marker.isFile() && CHANGE_PATH.test(path) ? path : undefined;
      }
      if (dirname(dir) === dir) return;
    }
  } catch {
    return;
  }
}

function trust(root: string) {
  return {
    // An empty entry resets a safe.directory list inherited from Git's system or user config.
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'safe.directory',
    GIT_CONFIG_VALUE_0: '',
    GIT_CONFIG_KEY_1: 'safe.directory',
    GIT_CONFIG_VALUE_1: root,
    GIT_CONFIG_PARAMETERS: '',
    GIT_TERMINAL_PROMPT: '0',
  };
}

/** The studio creates and checks this worktree before Codex is launched in it. */
export function changeWorktreeGit(folder: string, product: string) {
  const path = relative(product, folder);
  if (path.split(sep).length !== 3 || !CHANGE_PATH.test(path.replaceAll(sep, '/'))) return;
  const root = linkedRoot(folder);
  if (root && relative(root, join(realpathSync.native(product), path)) === '') return trust(root);
}

/**
 * Preserve just the exact trust for this Git invocation. Caller-supplied Git settings, including
 * other paths and wildcards, still stay out. A nested repository is a different root.
 */
export function worktreeGitTrust(cwd: string, source: NodeJS.ProcessEnv = process.env) {
  if (source.GIT_CONFIG_COUNT !== '2' || !source.GIT_CONFIG_VALUE_1) return;
  const root = linkedRoot(cwd);
  if (!root || source.GIT_CONFIG_VALUE_1 !== root) return;
  const scoped = trust(root);
  if (Object.entries(scoped).every(([key, value]) => source[key] === value)) return scoped;
}
