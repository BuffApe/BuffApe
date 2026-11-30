import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The files BuffCore's CLI ships beside its code: the agent skills a product gets and the
 * changelog `ape upgrade` reads. They are written once in BuffCore (`.claude/skills`, the root
 * `CHANGELOG.md`); the build copies them into the package (`packages/cli/skills`,
 * `packages/cli/CHANGELOG.md`, both git-ignored) for the published release.
 */
export type Bundled = 'skills' | 'CHANGELOG.md';

const SOURCE: Record<Bundled, string> = {
  skills: '.claude/skills',
  'CHANGELOG.md': 'CHANGELOG.md',
};

/** A CLI package folder that is `packages/cli` of a BuffCore checkout (an install never is). */
const isCheckout = (cli: string) =>
  basename(cli) === 'cli' && basename(dirname(cli)) === 'packages';

/**
 * Where `name` is for the CLI package at `cli`: in a BuffCore checkout, the source (so never a
 * copy left by an earlier build); installed, the package's copy. Null when it is missing.
 */
export function bundledPath(cli: string, name: Bundled): string | null {
  const file = isCheckout(cli) ? join(cli, '..', '..', SOURCE[name]) : join(cli, name);
  return existsSync(file) ? file : null;
}

/** The folder of the CLI package that is running: the first one up with a package.json. */
export function runningCli(from = dirname(fileURLToPath(import.meta.url))): string {
  let dir = from;
  while (!existsSync(join(dir, 'package.json'))) {
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`No package.json above ${from}`);
    dir = parent;
  }
  return dir;
}

/** The skills a product gets: BuffCore's `ape-*` skills, but not `ape-release` (BuffCore only). */
export const isProductSkill = (name: string) => name.startsWith('ape-') && name !== 'ape-release';
