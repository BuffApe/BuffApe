// A snapshot taken in a linked worktree runs on its own: the environment its servers get is built
// here from tracked files, never read from main's `.env`, the studio's environment or the shell.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Surface } from '@buffcore/config';
import { linkedWorktree, worktreeEnvironment } from '../ui/worktree-environment.ts';
import { accessDenied } from './access-denied.ts';
import { t } from './messages.ts';
import { SnapshotAccessRefused, SnapshotRefused } from './snapshot-refused.ts';

export { SnapshotRefused } from './snapshot-refused.ts';

/** The addresses of one run: each is `http://127.0.0.1:<port>`, the API's a stand-in. */
export interface RunAddresses {
  admin: string;
  app: string;
  api: string;
}

// The keys that say where a server listens or what it talks to. The run chooses these itself.
const ADDRESSES = [
  'APE_API_PORT',
  'APE_API_URL',
  'APE_ADMIN_URL',
  'APE_APP_URL',
  'VITE_API_URL',
  'VITE_APP_URL',
  'EXPO_PUBLIC_API_URL',
  'EXPO_PUBLIC_STUDIO_ORIGIN',
];

/** Nothing listens on port 9 (the discard port): a fixture address no one can connect to. */
const CLOSED = '127.0.0.1:9';

export interface SnapshotEnvironment {
  /** What this process validates and fingerprints: no address, no secret a person wrote. */
  base: NodeJS.ProcessEnv;
  /** The environment of one server: `base` and the addresses `ape dev` gives that server. */
  server(surface: Extract<Surface, 'admin' | 'app'>, addresses: RunAddresses): NodeJS.ProcessEnv;
}

/** Whether a `.git` is here or in a folder above. */
const underGit = (root: string): boolean => {
  for (let dir = root; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return true;
    if (dirname(dir) === dir) return false;
  }
};

/**
 * Whether `root` is a Git worktree other than main's. A folder under no Git is not one; Git failing
 * inside one is refused, because "not linked" would take main's `.env` and servers.
 */
export function isLinkedCheckout(root: string): boolean {
  try {
    return linkedWorktree(root);
  } catch (error) {
    if (accessDenied(error)) throw new SnapshotAccessRefused('prototype.snapshotGitAccess');
    if (!underGit(root)) return false;
    throw new SnapshotRefused(t('prototype.gitFailed'));
  }
}

/**
 * The tracked `.env.example` (read from the index), system plumbing, fixture values and secrets made
 * for this run and never written. The worktree's own `.env` files are not read.
 */
export function snapshotEnvironment(
  root: string,
  shell: NodeJS.ProcessEnv = process.env,
): SnapshotEnvironment {
  const { values, source } = worktreeEnvironment(root, shell);
  const tracked = Object.fromEntries(
    Object.entries(values).filter(([key]) => !ADDRESSES.includes(key)),
  );
  const base: NodeJS.ProcessEnv = {
    ...tracked,
    ...source,
    APE_ENV: 'development',
    APE_AI_MODE: 'fixture',
    DATABASE_URL: `postgres://fixture@${CLOSED}/fixture`,
    REDIS_URL: `redis://${CLOSED}`,
    APE_AUTH_SECRET: randomBytes(32).toString('hex'),
    APE_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  };
  return {
    base,
    server: (surface, { admin, app, api }) => ({
      ...base,
      APE_API_URL: api,
      APE_ADMIN_URL: admin,
      APE_APP_URL: app,
      ...(surface === 'admin'
        ? { VITE_API_URL: api, VITE_APP_URL: app }
        : // The run's admin draws the scenes, the studio's prototype home among them, which frames
          // the app: it is the only origin the app lets frame it. Never main's studio.
          { EXPO_PUBLIC_API_URL: api, EXPO_PUBLIC_STUDIO_ORIGIN: admin }),
    }),
  };
}

/** The refusal for `--remake` in a linked worktree: a full snapshot reuses what did not change. */
export const remakeRefused = () => new SnapshotRefused(t('prototype.linkedRemake'));
