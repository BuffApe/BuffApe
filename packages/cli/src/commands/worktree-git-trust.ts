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

/**
 * A scoped turn's environment (`trust` below): a safe.directory entry on git's command line with
 * an empty value or none, which git reads as starting the list over. In `GIT_CONFIG_KEY_n` with
 * an empty `GIT_CONFIG_VALUE_n`, or as a whole `GIT_CONFIG_PARAMETERS` item in any form git writes
 * or reads: `'safe.directory'=''`, `'safe.directory'=`, `'safe.directory'` or `'safe.directory='`.
 */
export const scopedTurn = (base: NodeJS.ProcessEnv) => {
  const upper = new Map(Object.entries(base).map(([key, value]) => [key.toUpperCase(), value]));
  return [...upper].some(([key, value = '']) => {
    const at = /^GIT_CONFIG_KEY_(\d+)$/.exec(key)?.[1];
    if (at !== undefined)
      return /^safe\.directory$/i.test(value.trim()) && upper.get(`GIT_CONFIG_VALUE_${at}`) === '';
    return (
      key === 'GIT_CONFIG_PARAMETERS' &&
      /(^|\s)'safe\.directory(?:'(?:=(?:'')?)?|=')(?=\s|$)/i.test(value)
    );
  });
};

/**
 * The call's command-line settings start with an empty safe.directory entry, so the list carried
 * from config trusts nothing: kept when there is at least one entry and the first already is one
 * (the exact worktree trust), else put first, the caller's entries after it in their order.
 */
export function startOver(env: Record<string, string>) {
  const first =
    /^safe\.directory$/i.test(env.GIT_CONFIG_KEY_0 ?? '') && env.GIT_CONFIG_VALUE_0 === '';
  const count = /^\d+$/.test(env.GIT_CONFIG_COUNT ?? '') ? Number(env.GIT_CONFIG_COUNT) : 0;
  if (count >= 1 && first) return;
  for (let at = count; at > 0; at--) {
    env[`GIT_CONFIG_KEY_${at}`] = env[`GIT_CONFIG_KEY_${at - 1}`] ?? '';
    env[`GIT_CONFIG_VALUE_${at}`] = env[`GIT_CONFIG_VALUE_${at - 1}`] ?? '';
  }
  Object.assign(env, {
    GIT_CONFIG_COUNT: String(count + 1),
    GIT_CONFIG_KEY_0: 'safe.directory',
    GIT_CONFIG_VALUE_0: '',
  });
}
