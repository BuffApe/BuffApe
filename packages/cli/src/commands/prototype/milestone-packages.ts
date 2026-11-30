import { existsSync, realpathSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, isAbsolute, join, posix, relative, sep } from 'node:path';

/** Bare packages already resolved, and the registry store folders of a lockfile path. */
export type Packages = Readonly<{
  found: Map<string, string | null | undefined>;
  registry: (lock: string) => ReadonlyMap<string, string>;
}>;

/**
 * A bare import: a `node:` builtin, or a registry package (`thirdParty`), or (as a string) a
 * workspace package linked into this repository or any other package in a node_modules folder.
 * Anything else, including a link out of the repository, is unavailable. A plain builtin name
 * (`events`, `path`, `fs/promises`) is the builtin only when no package of that name is installed:
 * a bundler takes the installed one, so it is judged like any other package (a polyfill that is a
 * linked workspace package makes every edit count). Only `node:` always means the builtin.
 */
export function bare(
  spec: string,
  from: string,
  top: string,
  packages: Packages,
): string[] | string | undefined {
  if (spec.startsWith('node:')) return [];
  const pkg = spec
    .split('/')
    .slice(0, spec.startsWith('@') ? 2 : 1)
    .join('/');
  if (!/^(?:@[\w.-]+\/)?[\w.-]+$/.test(pkg)) return;
  const key = `${from}\0${pkg}`;
  const cache = packages.found;
  if (!cache.has(key)) cache.set(key, installed(pkg, from, top, packages.registry));
  const found = cache.get(key);
  if (found === undefined) return builtinModules.includes(spec) ? [] : undefined;
  return found === null ? [] : found;
}

function installed(
  pkg: string,
  from: string,
  top: string,
  registry: Packages['registry'],
): string | null | undefined {
  for (let folder = from; ; folder = dirname(folder)) {
    const path = join(folder, 'node_modules', pkg);
    if (existsSync(path)) {
      const real = realpathSync.native(path);
      const within = relative(top, real);
      const local = within !== '' && !within.startsWith('..') && !isAbsolute(within);
      if (/(^|[\\/])node_modules[\\/]/.test(local ? within : real))
        return thirdParty(real, top, registry) ? null : real;
      return local ? within.split(sep).join('/') : undefined;
    }
    if (dirname(folder) === folder) return;
  }
}

/** A package folder in pnpm's store: `<base>/node_modules/.pnpm/<folder>/node_modules/<name>`. */
const STORE =
  /^(.*?)[\\/]node_modules[\\/]\.pnpm[\\/]([^\\/]+)[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)$/;

/**
 * Third-party only when all hold: the real folder is in the store of a base inside this
 * repository, and the approved commit's lockfile at that base names the folder, with this
 * package name, as a registry install. Anything else (a hoisted copy, a file, link, workspace,
 * git or tarball source, a missing entry or lockfile) reaches beyond.
 */
function thirdParty(real: string, top: string, registry: Packages['registry']): boolean {
  const match = STORE.exec(real);
  if (!match) return false;
  const [, base, folder, name] = match as unknown as string[];
  const at = relative(top, base as string);
  if (at.startsWith('..') || isAbsolute(at)) return false;
  const lock = posix.join(at.split(sep).join('/'), 'pnpm-lock.yaml');
  return registry(lock).get(folder as string) === (name as string).split(sep).join('/');
}
