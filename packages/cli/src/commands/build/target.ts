// What a build is made from and where it goes: the commit checked out, the product's app and
// console, and one folder per commit, `dist/build-<commit>/` (git-ignored with the rest of `dist/`).
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { surfaceDir } from '../prototype/export.ts';
import { shortCommit, uncommitted } from '../prototype/report.ts';

export type Platform = 'web' | 'android' | 'ios';
export const PLATFORMS: Platform[] = ['web', 'android', 'ios'];

export interface Target {
  /** The product's root: the folder with `buffcore.config.ts`. */
  root: string;
  /** The product's package name. */
  name: string;
  /** The commit checked out, short; `null` in a new product with no commit yet (web only). */
  commit: string | null;
  /** Tracked or new files changed since that commit (always, with no commit). */
  changed: boolean;
  /**
   * `dist/build-<commit>`; a web build of changed files goes to `dist/build-<commit>-changed`
   * (Android builds the commit itself, so its changes stay out), and one with no commit yet to
   * `dist/build-uncommitted`.
   */
  folder: string;
  app?: string;
  admin?: string;
}

/** The commit checked out, or `null` with none yet (or no git repository). */
function commitOf(root: string): string | null {
  try {
    return shortCommit(root);
  } catch {
    return null;
  }
}

/** The build's target in a product. Only a web build runs before the first commit. */
export function targetOf(root: string, platform: Platform): Target {
  const commit = commitOf(root);
  if (!commit && platform !== 'web')
    throw new Error(
      `${root} has no commit yet: the ${platform} build is made from one, so commit first.`,
    );
  const changed = !commit || uncommitted(root).length > 0;
  const name = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name ?? 'app';
  const app = surfaceDir(root, 'app');
  const admin = surfaceDir(root, 'admin');
  const folder = !commit
    ? 'build-uncommitted'
    : `build-${commit}${changed && platform === 'web' ? '-changed' : ''}`;
  return {
    root,
    name: String(name).replace(/^@[^/]+\//, ''),
    commit,
    changed,
    folder: join(root, 'dist', folder),
    ...(app ? { app } : {}),
    ...(admin ? { admin } : {}),
  };
}

/** A path as the result names it: from the product's root, with forward slashes. */
export const fromRoot = (target: Target, path: string) =>
  relative(target.root, path).replaceAll('\\', '/');

/**
 * The addresses the builds are made with: the environment's, then the product's `.env` (as
 * `ape dev` reads them). A build for a server is made with its addresses in the environment.
 */
export function addresses(root: string): { api?: string; app?: string } {
  const file = join(root, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
  return {
    ...(process.env.APE_API_URL ? { api: process.env.APE_API_URL } : {}),
    ...(process.env.APE_APP_URL ? { app: process.env.APE_APP_URL } : {}),
  };
}
