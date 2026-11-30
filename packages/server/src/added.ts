import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { type ExtensionGrant, uploadKindsFit } from '@buffcore/config';
import { grantAdded } from './composition-extensions.ts';
import type { ModuleManifest } from './module.ts';

// Packages a cloud adds to a product from outside its repository (the kernel contract, §9): one
// optional list, `.ape/added.json` beside `buffcore.config.ts`, which git ignores and the cloud
// writes for the development box and the production build. Each entry is an extension's grant
// plus where its code is on this box. The composition spreads them after the extensions it grants;
// `resolveComposition()` checks them like any extension. With no list, nothing changes.

/** One added package: its grant, and its folder (with its package.json), absolute or from the root. */
export interface AddedPackage extends ExtensionGrant {
  path: string;
}

/** The list, from the product's root. */
export const ADDED_LIST = '.ape/added.json';

const CONFIG = ['buffcore.config.ts', 'buffcore.config.js'];

/** The product's root at or above a folder: the one with `buffcore.config.ts`. */
export function productRoot(from: string): string | undefined {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    if (CONFIG.some((name) => existsSync(join(dir, name)))) return dir;
    if (dirname(dir) === dir) return undefined;
  }
}

const isStrings = (v: unknown) =>
  v === undefined || (Array.isArray(v) && v.every((x) => typeof x === 'string'));

/** The list at a product's root, by extension key; empty when there is none. */
export function readAddedList(root: string): Record<string, AddedPackage> {
  const file = join(root, ADDED_LIST);
  if (!existsSync(file)) return {};
  const list = JSON.parse(readFileSync(file, 'utf8')) as Record<string, AddedPackage>;
  for (const [key, entry] of Object.entries(list)) {
    const fits =
      typeof entry?.package === 'string' &&
      typeof entry.path === 'string' &&
      isStrings(entry.reads) &&
      isStrings(entry.hosts) &&
      isStrings(entry.places);
    if (!fits)
      throw new Error(
        `${ADDED_LIST}: "${key}" needs { package, path, reads?, hosts?, places? }, the path being its folder on this box.`,
      );
    if (!uploadKindsFit(entry.uploads))
      throw new Error(`${ADDED_LIST}: "${key}": uploads is a list of upload kind names.`);
  }
  return list;
}

type Exported = string | { import?: string; default?: string } | undefined;

/** A package's file for one of its exports (`.`, `./admin`): absolute, from its package.json. */
export function packageEntry(dir: string, subpath = '.'): string | undefined {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    exports?: string | Record<string, Exported>;
    main?: string;
  };
  const exported: Exported =
    typeof pkg.exports === 'string'
      ? subpath === '.'
        ? pkg.exports
        : undefined
      : (pkg.exports?.[subpath] ?? (subpath === '.' && !pkg.exports ? pkg.main : undefined));
  const file = typeof exported === 'string' ? exported : (exported?.import ?? exported?.default);
  return file ? resolve(dir, file) : undefined;
}

/**
 * The packages a cloud added, loaded and carrying their grants, for the composition:
 * `[...granted, ...(await addedPackages(import.meta.url))]` (`extensions.gen.ts`). `from` is any
 * file in the product; the list is found at the root above it.
 */
export async function addedPackages(from: string | URL): Promise<ModuleManifest[]> {
  const path = typeof from === 'string' && !from.startsWith('file:') ? from : fileURLToPath(from);
  const root = productRoot(dirname(path));
  if (!root) return [];
  const loaded: ModuleManifest[] = [];
  for (const [key, entry] of Object.entries(readAddedList(root))) {
    const dir = resolve(root, entry.path);
    const file = existsSync(join(dir, 'package.json')) ? packageEntry(dir) : undefined;
    if (!file)
      throw new Error(
        `${ADDED_LIST}: no package with an entry at ${dir} for "${key}" (${entry.package}): fix its path.`,
      );
    const manifest = (await import(pathToFileURL(file).href)).default as ModuleManifest | undefined;
    if (!manifest?.extension)
      throw new Error(
        `${ADDED_LIST}: "${key}" (${entry.package}) isn't an extension: a package added from outside the repository is made with defineExtension.`,
      );
    if (manifest.key !== key)
      throw new Error(
        `${ADDED_LIST} lists ${entry.package} as "${key}", but its key is "${manifest.key}": list it under "${manifest.key}".`,
      );
    loaded.push(grantAdded({ ...manifest }, entry));
  }
  return loaded;
}
