import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { lstat, mkdir, readdir, realpath, stat, symlink } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parse } from 'yaml';
import { same } from './change-merge-clean.ts';
import { record } from './merge-install-packages.ts';
import { plainSpelling } from './merge-install-settings.ts';

/** Only these dot folders are packages' own: the virtual store and the command links. */
const KEPT = new Set(['.bin', '.pnpm']);

const isFolder = (path: string) =>
  stat(path).then(
    (info) => info.isDirectory(),
    () => false,
  );
const exists = (path: string) =>
  lstat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return false;
      throw error;
    },
  );

/**
 * Where main's entry of a `node_modules` folder points from the merged checkout: a link to one of
 * main's own packages (or to its root) points at the merged checkout's copy of it (the merged code
 * is what a check must read); any other entry (a package in the store, a link outside the product)
 * at main's own folder. Nothing when the merged checkout has no such package, or main's link points
 * nowhere.
 */
async function targetOf(entry: string, mainTop: string, top: string): Promise<string | undefined> {
  try {
    const real = await realpath(entry);
    const rel = relative(mainTop, real);
    const own = !rel.startsWith('..') && !isAbsolute(rel);
    if (!(await lstat(entry)).isSymbolicLink() || !own || rel.split(sep).includes('node_modules'))
      return real;
    const merged = join(top, rel);
    return (await isFolder(merged)) ? merged : undefined;
  } catch {
    return undefined;
  }
}

/** One folder of links: a real folder for `node_modules` and each scope, a link for everything else. */
async function linkFolder(from: string, to: string, mainTop: string, top: string) {
  await mkdir(to);
  const entries = await readdir(from, { withFileTypes: true });
  await Promise.all(
    entries.map(async (entry) => {
      const name = entry.name;
      if (name.startsWith('.') && !KEPT.has(name)) return;
      const path = join(from, name);
      if (name.startsWith('@') && entry.isDirectory())
        return linkFolder(path, join(to, name), mainTop, top);
      if (!entry.isSymbolicLink() && !entry.isDirectory()) return;
      const target = await targetOf(path, mainTop, top);
      if (target) await symlink(target, join(to, name), 'junction');
    }),
  );
}

/**
 * Whether the project folder `base` of the lockfile in `dir` (inside the checkout `top`) is
 * `plain` (its real path is the checkout's real path plus its own path), `absent`, or `link`: it,
 * or a folder above it from the checkout's root down, is a link or junction (`lstat`, and the real
 * path for what `lstat` calls a folder), or its spelling is not a plain path inside (`..`,
 * absolute, escapes: the install path's `plainSpelling`).
 */
function projectState(top: string, dir: string, base: string): 'plain' | 'absent' | 'link' {
  if (!plainSpelling(base) || isAbsolute(base) || /(^|[\\/])\.\.([\\/]|$)/.test(base))
    return 'link';
  const rel = relative(top, join(dir, base));
  let at = top;
  for (const part of rel.split(/[\\/]/).filter((name) => name && name !== '.')) {
    at = join(at, part);
    try {
      if (lstatSync(at).isSymbolicLink()) return 'link';
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'absent';
      throw error;
    }
  }
  return same(realpathSync.native(at), join(realpathSync.native(top), rel)) ? 'plain' : 'link';
}

/**
 * The merged checkout resolves the packages main's checkout resolves, without a package manager:
 * for each project of the lockfile, a `node_modules` folder of its own (a real folder, made only
 * where the project has none, whether a folder or a link) whose entries are links to main's
 * installed packages, see `targetOf`. Nothing is made unless every project folder is the
 * checkout's own (its real path is the checkout's real path plus its own path, the recipe of
 * `removeLinks`): a project that is a link, or under one, could lead a folder out of the checkout.
 * Only links are made, nothing is written into main's folders by this step, and the checkout's
 * removal takes each link as itself. A failure leaves what was made (removed with the checkout)
 * and the checks run as they did before this step: a missing package says so.
 */
export async function linkMainPackages(top: string, mainTop: string, dir: string, mainDir: string) {
  try {
    const real = realpathSync.native(mainTop);
    if (real === realpathSync.native(top)) return;
    const lock = record(parse(readFileSync(join(dir, 'pnpm-lock.yaml'), 'utf8')));
    const bases = Object.keys(record(lock.importers));
    const projects = bases.length ? bases : ['.'];
    // A project the checkout lacks is skipped; one that is a link, or under one, refuses them all.
    const present = projects.filter((base) => {
      const state = projectState(top, dir, base);
      if (state === 'link') throw new Error('link');
      return state === 'plain';
    });
    for (const base of present) {
      const from = join(mainDir, base, 'node_modules');
      const to = join(dir, base, 'node_modules');
      if (!(await isFolder(from)) || (await exists(to))) continue;
      await linkFolder(from, to, real, resolve(top));
    }
  } catch {
    /* The old behaviour: the check that needs a package fails with the missing package's name. */
  }
}
