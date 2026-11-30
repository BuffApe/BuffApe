// What a refactor must leave unchanged (W12), measured the same way on the base
// commit and on the change: the manifest, each route's schemas, each package's exports, and how
// many files pass the size limit and reach past a boundary.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ModuleManifest } from '@buffcore/server';
import { resolveComposition } from '@buffcore/server';
import { loadComposition } from '../project.ts';
import { exportNames } from './boundaries.ts';
import { boundaryReaches } from './check-boundaries.ts';
import { loadInventory } from './inventory.ts';
import { repoRootOf } from './inventory-files.ts';
import { sizeReport } from './size.ts';

export interface Facts {
  manifest: unknown;
  schemas: Record<string, unknown>;
  exports: Record<string, unknown>;
  overSize: number;
  boundaries: number;
}

/** One part of a refactor's proof: what was compared, and why it failed. */
export interface Proof {
  name: string;
  ok: boolean;
  detail?: string;
}

/** Each route's schemas as JSON Schema, by its key: what it takes and what it answers. */
export function schemasOf(modules: readonly ModuleManifest[]): Record<string, unknown> {
  const json = (s: { toJSONSchema: (o: object) => unknown } | undefined, io: string) => {
    if (!s) return undefined;
    try {
      return s.toJSONSchema({ io, unrepresentable: 'any' }); // the schema's own zod, base or change
    } catch (error) {
      return `unrepresentable: ${(error as Error).message}`;
    }
  };
  const out: Record<string, unknown> = {};
  for (const m of modules)
    for (const { route: r } of m.routes ?? [])
      out[`${m.key}.${r.name} ${r.method} ${r.path}`] = {
        params: json(r.params, 'input'),
        query: json(r.query, 'input'),
        body: json(r.body, 'input'),
        response: json(r.response, 'output'),
      };
  return out;
}

/**
 * Each package's `exports` and the names its entries export.
 * shortcut: `export * from` is not followed, so a name removed behind one goes unseen; follow it
 * when a package's public entry starts re-exporting whole files.
 */
export function exportsOf(repo: string): Record<string, unknown> {
  const listed = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: repo,
    encoding: 'utf8',
  });
  const out: Record<string, unknown> = {};
  for (const path of listed.split('\n').filter((p) => /(^|\/)package\.json$/.test(p))) {
    if (!existsSync(join(repo, path))) continue;
    const pkg = JSON.parse(readFileSync(join(repo, path), 'utf8'));
    if (!pkg.exports) continue;
    const targets = JSON.stringify(pkg.exports).match(/"\.\/[^"]+\.tsx?"/g) ?? [];
    const names: Record<string, string[]> = {};
    for (const target of new Set(targets)) {
      const file = join(repo, dirname(path), JSON.parse(target));
      if (existsSync(file)) names[JSON.parse(target)] = exportNames(readFileSync(file, 'utf8'));
    }
    out[pkg.name ?? path] = { exports: pkg.exports, names };
  }
  return out;
}

/** The facts of the product at `root`, from its files as they are now. */
export async function refactorFacts(root: string): Promise<Facts> {
  const composition = await loadComposition(root);
  let modules: readonly ModuleManifest[];
  try {
    modules = resolveComposition(composition).modules;
  } catch {
    modules = composition.modules; // the manifest's `problem` says why the app wouldn't start
  }
  const repo = repoRootOf(root);
  const size = sizeReport(repo);
  return {
    manifest: await loadInventory(root),
    schemas: schemasOf(modules),
    exports: exportsOf(repo),
    overSize: size.over.length + size.pending.length,
    boundaries: (await boundaryReaches(root)).length,
  };
}

/** Where two JSON values first differ, as a path (`modules[3].routes[0].path`), or null. */
export function firstDifference(a: unknown, b: unknown, at = ''): string | null {
  if (JSON.stringify(a) === JSON.stringify(b)) return null;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return at || '(the whole)';
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    const path = Array.isArray(a) ? `${at}[${key}]` : at ? `${at}.${key}` : key;
    const found = firstDifference(
      (a as Record<string, unknown>)[key],
      (b as Record<string, unknown>)[key],
      path,
    );
    if (found) return found;
  }
  return at || '(the whole)';
}

/** The base's facts against the change's: identical where it must be, no worse where it counts. */
export function compareFacts(base: Facts, head: Facts): Proof[] {
  const same = (name: string, key: 'manifest' | 'schemas' | 'exports'): Proof => {
    const at = firstDifference(base[key], head[key]);
    return at ? { name, ok: false, detail: `changed at ${at}` } : { name, ok: true };
  };
  const noWorse = (name: string, key: 'overSize' | 'boundaries'): Proof =>
    head[key] <= base[key]
      ? { name, ok: true }
      : { name, ok: false, detail: `${base[key]} before, ${head[key]} now` };
  return [
    same('the manifest is identical', 'manifest'),
    same("every route's schemas are identical", 'schemas'),
    same("every package's exports are identical", 'exports'),
    noWorse('no more files over the size limit', 'overSize'),
    noWorse('no more reaches past a boundary', 'boundaries'),
  ];
}
