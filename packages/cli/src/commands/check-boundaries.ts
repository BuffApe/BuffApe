import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { ADDED_LIST, readAddedList } from '@buffcore/server';
import { findRoot } from '../project.ts';
import {
  entityNames,
  exportNames,
  importsOf,
  isTestFile,
  type Owned,
  ownerOf,
  type Reach,
  type Resolve,
  reachesIn,
} from './boundaries.ts';
import { checkPlaces } from './check-places.ts';
import { loadInventory } from './inventory.ts';
import { compositionFile, filesUnder, relPath, repoRootOf } from './inventory-files.ts';

const SOURCE = /\.(ts|tsx|js|mjs)$/;
const slash = (path: string) => path.replaceAll('\\', '/');

/** The package's own source files (its folder, or its built `dist`), tests left out. */
function packageFiles(dir: string): string[] {
  return filesUnder(dir)
    .filter((f) => SOURCE.test(f) && !f.endsWith('.d.ts') && !isTestFile(f))
    .map((f) => `${dir}/${f}`);
}

/** The nearest `package.json` above a folder: its name and exports. */
function hostPackage(dir: string): { name: string; dir: string; exports: object } | undefined {
  for (let at = dir; dirname(at) !== at; at = dirname(at)) {
    const file = join(at, 'package.json');
    if (!existsSync(file)) continue;
    const { name, exports } = JSON.parse(readFileSync(file, 'utf8'));
    return { name, dir: slash(at), exports: exports ?? {} };
  }
  return undefined;
}

const read = (file: string) => readFileSync(file, 'utf8');

/** A package's public entry as messages name it: its package export from outside the repository, else its `index.ts`. */
function entryOf(dir: string, repo: string, host: ReturnType<typeof hostPackage>): string {
  const exported = host && `./${basename(dir)}` in host.exports;
  if (exported && !dir.startsWith(slash(repo))) return `${host.name}/${basename(dir)}`;
  return relPath(repo, `${dir}/index.ts`);
}

/** The owner map from the composition (`ape manifest`): each package's folder, entry, tables, entities and exports. */
export async function ownerMap(root: string): Promise<{ packages: Owned[]; hosts: string[] }> {
  const repo = repoRootOf(root);
  const composition = compositionFile(root);
  const packages: Owned[] = [];
  const hosts = new Set<string>();
  for (const m of (await loadInventory(root)).modules) {
    const file = m.file && resolve(repo, m.file);
    if (!file || file === composition) continue; // declared beside the composition: no folder of its own
    const dir = slash(dirname(file));
    const host = hostPackage(dir);
    if (host?.name) hosts.add(host.name);
    const index = ['index.ts', 'index.js'].map((f) => `${dir}/${f}`).find(existsSync);
    packages.push({
      ...{ key: m.key, dir, entry: entryOf(dir, repo, host), tables: m.tables },
      entities: packageFiles(dir).flatMap((f) => entityNames(read(f))),
      exports: index ? exportNames(read(index)) : [],
      ...(m.extension ? { extension: true } : {}),
    });
  }
  return { packages, hosts: [...hosts] };
}

/** Relative specifiers by path (the extension as written, or `.ts`, or `/index.ts`); a host package's by Node's resolution. */
export function resolver(hosts: readonly string[]): Resolve {
  return (spec, from) => {
    if (spec.startsWith('.')) {
      const path = resolve(dirname(from), spec);
      const tries = [path, `${path}.ts`, `${path}.tsx`, join(path, 'index.ts')];
      return slash(tries.find((p) => existsSync(p)) ?? path);
    }
    if (!hosts.some((h) => spec === h || spec.startsWith(`${h}/`))) return undefined;
    try {
      return slash(createRequire(from).resolve(spec));
    } catch {
      return undefined; // not resolvable from here: the type check says so
    }
  };
}

/** The repository's own source files (tracked, and new ones not ignored), absolute. */
function repoFiles(repo: string): string[] {
  const listed = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: repo,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return listed
    .split('\n')
    .filter((path) => SOURCE.test(path))
    .map((path) => slash(join(repo, path)));
}

/** Every reach-in in the repository's own files (tracked, and new ones not ignored). */
export function findReaches(repo: string, packages: Owned[], hosts: string[]): Reach[] {
  const resolve = resolver(hosts);
  return repoFiles(repo)
    .filter((file) => ownerOf(file, packages) && existsSync(file))
    .flatMap((file) => reachesIn(file, readFileSync(file, 'utf8'), packages, resolve))
    .map((r) => ({ ...r, file: relPath(repo, r.file) }));
}

/**
 * The product's own imports of a package a cloud added from outside the repository (the kernel
 * contract §9): never, so the product still builds once the list is gone. An added package
 * reaches the product only through registries and hook points.
 */
export function addedReaches(repo: string, root: string): Reach[] {
  const added = Object.entries(readAddedList(root)).map(([key, entry]) => ({
    key,
    name: entry.package,
    dir: slash(resolve(root, entry.path)),
  }));
  if (!added.length) return [];
  const inside = (target: string, dir: string) => target === dir || target.startsWith(`${dir}/`);
  return repoFiles(repo).flatMap((file) => {
    if (!existsSync(file)) return [];
    return importsOf(readFileSync(file, 'utf8')).flatMap(({ line, spec }) => {
      const target = spec.startsWith('.') ? slash(resolve(dirname(file), spec)) : undefined;
      const hit = added.find(
        (a) =>
          spec === a.name ||
          spec.startsWith(`${a.name}/`) ||
          (target !== undefined && inside(target, a.dir)),
      );
      if (!hit) return [];
      const message = `imports ${hit.name}, which a cloud added from outside the repository (${ADDED_LIST}): the product never imports one; it reaches the product through its registries and hook points`;
      const at = { file: relPath(repo, file), line, from: 'product', to: hit.key };
      return [{ ...at, kind: 'added' as const, message }];
    });
  });
}

/** What the check prints when a package reaches past its boundaries: one line each. */
export function report(reaches: readonly Reach[]): string[] {
  return reaches.length
    ? [
        'A package reaches past its boundaries (the ape-add-module and ape-add-extension skills):',
        ...reaches.map((r) => `${r.file}:${r.line}: ${r.message}`),
      ]
    : [];
}

/** Every reach past a boundary in the product at `root`'s repository. */
export async function boundaryReaches(root: string): Promise<Reach[]> {
  const { packages, hosts } = await ownerMap(root);
  const repo = repoRootOf(root);
  return [...findReaches(repo, packages, hosts), ...addedReaches(repo, root)];
}

/**
 * `ape check boundaries`: fail on a package reaching past another's public entry (contract §7),
 * and on an extension reaching the outside past `outbound(ctx)`.
 */
export async function checkBoundaries(root = findRoot()): Promise<void> {
  const failed = report(await boundaryReaches(root));
  await checkPlaces(root);
  if (!failed.length) return;
  console.error(failed.join('\n  '));
  process.exitCode = 1;
}
