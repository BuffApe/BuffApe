// A change's worktree gets the product's packages from this computer's store, so a turn's commit
// passes the product's hooks. pnpm downloads nothing and runs no package's scripts or pnpmfile.
import { type SpawnOptions, spawn } from 'node:child_process';
import { join } from 'node:path';
import { stopTree } from '../runner.ts';
import { resolveAgent, turnEnvironment } from './process.ts';

/** Each way an install fails has its own whole message. */
type InstallFailure = 'chat.install' | 'chat.installPnpm' | 'chat.installSlow';

/** Installing a change's worktree failed: the message, and pnpm's own line for a refused install. */
export class WorktreeInstallError extends Error {
  readonly key: InstallFailure;
  readonly reason: string;
  constructor(key: InstallFailure, reason = '') {
    super(reason || key);
    this.key = key;
    this.reason = reason;
  }
}

/** How a worktree gets its packages: the tests give their own. Aborting the signal ends it. */
export type Install = (cwd: string, signal?: AbortSignal) => Promise<void>;
export const WORKTREE_INSTALL_TIMEOUT_MS = 10 * 60_000;

export const INSTALL_ARGS = [
  'install',
  '--offline',
  '--frozen-lockfile',
  '--ignore-scripts',
  '--ignore-pnpmfile',
];

/** pnpm's error line (or its last line), without colors, control characters or a URL's credentials. */
export const reasonOf = (output: string) => {
  const lines = output.split(/\r?\n/).map((line) =>
    line
      // biome-ignore lint/suspicious/noControlCharactersInRegex: removes terminal color codes
      .replace(/\u001b\[[0-9;]*[A-Za-z]/g, '')
      .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '')
      .trim(),
  );
  const line =
    lines.find((text) => /ERR_PNPM|ERROR|error/.test(text)) ?? lines.findLast(Boolean) ?? '';
  // The message ends the sentence itself.
  return line
    .replace(/(\/\/)[^/\s@]+@/g, '$1')
    .replace(/[.\s]+$/, '')
    .slice(0, 300);
};

/**
 * A merge's own fixed words for pnpm: one more flag, the folder pnpm must take as its workspace,
 * and `dir`: pnpm's `--dir` is the folder it runs in, so it never looks above it for a project.
 */
export interface InstallExtra {
  args?: readonly string[];
  env?: Readonly<Record<string, string>>;
  dir?: true;
}

/**
 * pnpm and the cmd that runs a .cmd, found as agents are (outside the product), with a turn's
 * environment (no product `.env`, no `APE_*`, no `NPM_*`, no `NODE_OPTIONS`) and corepack kept
 * offline.
 */
function findPnpm(root: string, source: NodeJS.ProcessEnv, extra: InstallExtra) {
  const env = { ...turnEnvironment(source, root), COREPACK_ENABLE_NETWORK: '0', ...extra.env };
  const args = [...INSTALL_ARGS, ...(extra.args ?? [])];
  const pnpm = resolveAgent('pnpm', root, env);
  const system = Object.entries(source).find(([key]) => key.toUpperCase() === 'SYSTEMROOT');
  const shell =
    process.platform === 'win32'
      ? resolveAgent('cmd', root, { PATH: join(system?.[1] ?? '', 'System32') })
      : null;
  const script = !!pnpm && /\.(cmd|bat)$/i.test(pnpm);
  if (!pnpm || (script && !shell)) return null;
  const options: SpawnOptions = {
    env,
    windowsHide: true,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  };
  // Through cmd the folder goes by a variable, quoted: cmd expands it once and never parses it.
  const dir = extra.dir ? (script ? ['--dir', '"%APE_INSTALL_DIR%"'] : ['--dir']) : [];
  return (cwd: string) =>
    script
      ? spawn(`"${pnpm}" ${[...args, ...dir].join(' ')}`, {
          ...options,
          env: extra.dir ? { ...env, APE_INSTALL_DIR: cwd } : env,
          cwd,
          shell: shell as string,
        })
      : spawn(pnpm, extra.dir ? [...args, ...dir, cwd] : args, { ...options, cwd });
}

/** The store install a turn (or a merge) runs: a timeout or Stop ends its whole tree. */
export function storeInstall(
  root: string,
  source: NodeJS.ProcessEnv = process.env,
  limit = WORKTREE_INSTALL_TIMEOUT_MS,
  extra: InstallExtra = {},
): Install {
  return (cwd, signal) =>
    new Promise((done, failed) => {
      const start = findPnpm(root, source, extra);
      if (!start) return failed(new WorktreeInstallError('chat.installPnpm'));
      // A turn stopped already never starts it (and says nothing of it).
      if (signal?.aborted) return failed(new WorktreeInstallError('chat.install'));
      const child = start(cwd);
      let output = '';
      let late = false;
      const keep = (chunk: Buffer | string) => {
        output = `${output}${chunk}`.slice(-64_000);
      };
      const end = () => stopTree(child, true, true);
      const timer = setTimeout(() => {
        late = true;
        end();
      }, limit);
      signal?.addEventListener('abort', end, { once: true });
      child.stdout?.on('data', keep);
      child.stderr?.on('data', keep);
      child.once('error', (error) => keep(`\n${error.message}`));
      child.once('close', (code) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', end);
        if (code === 0 && !late) done();
        else if (late) failed(new WorktreeInstallError('chat.installSlow'));
        else failed(new WorktreeInstallError('chat.install', reasonOf(output)));
      });
    });
}
