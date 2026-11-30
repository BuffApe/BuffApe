import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/**
 * A product's surfaces, each a folder with its package.json: the API's (with the composition), and
 * the admin's and the app's when it has them. A product made with `ape create` has them under
 * `apps/`; the playground has the API at its root and `admin/` and `app/` beside.
 */
export interface Surfaces {
  api: string;
  admin?: string;
  app?: string;
}

const withPackage = (dir: string) => (existsSync(join(dir, 'package.json')) ? dir : undefined);

export function surfacesOf(root: string): Surfaces {
  const apps = join(root, 'apps');
  const base = existsSync(join(apps, 'api', 'package.json')) ? apps : undefined;
  const at = (name: string) => withPackage(base ? join(apps, name) : join(root, name));
  const admin = at('admin');
  const app = at('app');
  return {
    api: base ? join(apps, 'api') : root,
    ...(admin ? { admin } : {}),
    ...(app ? { app } : {}),
  };
}

/** A surface's generated list of extensions: `src/extensions.gen.ts`. */
export const genFile = (surface: string) => join(surface, 'src', 'extensions.gen.ts');

/** A package installed for a surface: its folder (links followed), found as Node finds it. */
export function installedAt(name: string, from: string): string | undefined {
  for (let dir = from; ; dir = dirname(dir)) {
    const pkg = join(dir, 'node_modules', ...name.split('/'));
    if (existsSync(join(pkg, 'package.json'))) return realpathSync(pkg);
    if (dirname(dir) === dir) return undefined;
  }
}

export type PackageJson = {
  name?: string;
  version?: string;
  description?: string;
  exports?: unknown;
  dependencies?: Record<string, string>;
};

export const readPackage = (dir: string): PackageJson =>
  JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as PackageJson;

/** The BuffCore release actually installed for the product's API. */
export function installedRelease(api: string): string | undefined {
  const dir = installedAt('@buffcore/server', api);
  return dir ? readPackage(dir).version : undefined;
}

/** Set (a spec) or drop (undefined) one dependency of a surface; whether its package.json changed. */
export async function setDependency(surface: string, name: string, spec: string | undefined) {
  const file = join(surface, 'package.json');
  const json = JSON.parse(await readFile(file, 'utf8')) as PackageJson;
  const deps = json.dependencies ?? {};
  if (deps[name] === spec) return false;
  // The others keep their order; a new one goes where it sorts.
  const entries = Object.entries(deps).filter(([key]) => key !== name);
  if (spec !== undefined) {
    entries.splice(entries.findLastIndex(([key]) => key < name) + 1, 0, [name, spec]);
  }
  json.dependencies = Object.fromEntries(entries);
  await writeFile(file, `${JSON.stringify(json, null, 2)}\n`);
  return true;
}
