import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { packageEntry, readAddedList } from '@buffcore/server';
import { installedAt, surfacesOf } from './extension/surfaces.ts';

/** The repository a product lives in: the nearest folder up with `pnpm-workspace.yaml` or `.git`. */
export function repoRootOf(root: string): string {
  for (let dir = root; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml')) || existsSync(join(dir, '.git'))) return dir;
    if (dirname(dir) === dir) return root;
  }
}

/** A path as the inventory prints it: relative to the repository, with forward slashes. */
export const relPath = (repo: string, file: string) => relative(repo, file).split(sep).join('/');

const SOURCE = /\.(ts|tsx|js|mjs|jsx)$/;

/**
 * Every file under `dir`, by its path from `dir`, never entering `node_modules` (nor a folder in
 * `skip`) and never following a link: a package's dependencies are links into the whole store.
 */
export function filesUnder(dir: string, skip: readonly string[] = []): string[] {
  const found: string[] = [];
  const walk = (at: string) => {
    for (const entry of readdirSync(join(dir, at), { withFileTypes: true })) {
      const path = at ? `${at}/${entry.name}` : entry.name;
      if (entry.isFile()) found.push(path);
      else if (entry.isDirectory() && entry.name !== 'node_modules' && !skip.includes(entry.name))
        walk(path);
    }
  };
  if (existsSync(dir)) walk('');
  return found;
}

/** Source files under `dir`, leaving out tests, type declarations and dependencies. */
export async function sourceFiles(dir: string): Promise<string[]> {
  return filesUnder(dir, ['test'])
    .filter((f) => SOURCE.test(f) && !/\.(test|d)\.[a-z]+$/.test(f))
    .map((f) => join(dir, f));
}

/** The composition's file: `src/app.ts` (the playground) or `apps/api/src/app.ts` (a product). */
export function compositionFile(root: string): string | undefined {
  return [join(root, 'src', 'app.ts'), join(root, 'apps', 'api', 'src', 'app.ts')].find((p) =>
    existsSync(p),
  );
}

/** Where BuffCore's modules are (their sources in a checkout, `dist` when installed). */
export function buffcoreModulesDir(root: string): string | undefined {
  const from = [join(root, 'package.json'), join(root, 'apps', 'api', 'package.json')];
  for (const base of [...from.filter((p) => existsSync(p)), import.meta.url]) {
    try {
      return dirname(createRequire(base).resolve('@buffcore/modules'));
    } catch {
      // Not resolvable from here: try the next place.
    }
  }
  return undefined;
}

/**
 * Where the product's extensions' manifests are: the folder of each one's server entry (`src`,
 * or `dist` once published), for each it grants, as installed for its API, and each a cloud added.
 */
export function extensionDirs(
  root: string,
  grants: Readonly<Record<string, { package: string }>> = {},
): string[] {
  const api = surfacesOf(root).api;
  const granted = Object.values(grants).map((grant) => installedAt(grant.package, api));
  const added = Object.values(readAddedList(root)).map((entry) => resolve(root, entry.path));
  return [...granted, ...added].flatMap((dir) => {
    const entry = dir && existsSync(join(dir, 'package.json')) ? packageEntry(dir) : undefined;
    return entry ? [dirname(entry)] : [];
  });
}

const MODULE_KEY = /define(?:Module|Extension)\(\s*\{[\s\S]*?\bkey:\s*['"]([^'"]+)['"]/g;

export const declaredModuleKeys = (source: string) =>
  [...source.matchAll(MODULE_KEY)].flatMap(([, key]) => (key ? [key] : []));

/** Each module key's manifest file: the file whose `defineModule({ key: '…' })` (or `defineExtension`) names it. */
export async function moduleFiles(dirs: readonly string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (const dir of dirs) {
    for (const file of await sourceFiles(dir)) {
      const source = await readFile(file, 'utf8');
      for (const key of declaredModuleKeys(source)) if (!found.has(key)) found.set(key, file);
    }
  }
  return found;
}

/** The product's operator roles as its composition declares them (`identity: { roles: […] }`). */
export function declaredRoles(source: string): string[] {
  const roles = new Set<string>();
  for (const [, list] of source.matchAll(/\broles:\s*\[([^\]]*)\]/g)) {
    for (const [, role] of (list ?? '').matchAll(/['"]([^'"]+)['"]/g)) if (role) roles.add(role);
  }
  return [...roles];
}
