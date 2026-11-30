import { isDeepStrictEqual } from 'node:util';

export const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
/** A JSON object, or nothing when the text is not JSON. */
export const json = (text: string) => {
  try {
    return record(JSON.parse(text));
  } catch {
    return undefined;
  }
};

/** A command pnpm makes from a bin name drops its scope: what is left must be one plain name. */
const COMMAND = /^[\w~-][\w.~-]*$/;
const command = (name: unknown) => {
  if (typeof name !== 'string') return false;
  const left = name.startsWith('@') ? name.slice(name.indexOf('/') + 1) : name;
  return COMMAND.test(left) && !left.includes('..');
};
/** A bin's file stays in its package: no absolute, drive or home path and no `..` segment. */
const target = (path: unknown) =>
  typeof path === 'string' &&
  !/^(?:[\\/~]|[A-Za-z]:)/.test(path) &&
  !path.split(/[\\/]/).includes('..');

/**
 * Whether every command pnpm would link from this package.json has a plain name, in each form pnpm
 * reads: `bin` as a string (the command is the package's name, its scope dropped), `bin` as an
 * object (its keys), and `directories.bin` (a folder of commands we do not list: refused).
 */
export function plainBins(manifest: Record<string, unknown>): boolean {
  if (record(manifest.directories).bin !== undefined) return false;
  const { bin } = manifest;
  if (bin === undefined) return true;
  if (typeof bin === 'string') return command(manifest.name) && target(bin);
  if (!bin || typeof bin !== 'object' || Array.isArray(bin)) return false;
  return Object.entries(bin).every(([name, path]) => command(name) && target(path));
}

/** The `packages` key a lockfile importer's dependency points at: `name@version`, or an alias's own. */
export function packageKey(name: string, version: string): string {
  const base = version.split('(')[0] ?? '';
  return /^(?:@[^@/]+\/)?[^@:/]+@/.test(base) ? base : `${name}@${base}`;
}

/** The package name in a `packages` or `snapshots` key. */
export const packageName = (key: string) => {
  const at = key.indexOf('@', 1);
  return at > 0 ? key.slice(0, at) : key;
};

/** A `packages` entry pnpm fetches from a folder inside the checkout: its package.json is read instead. */
export const folderOf = (entry: unknown) => {
  const resolution = record(record(entry).resolution);
  const keys = Object.keys(resolution).sort().join();
  return resolution.type === 'directory' && keys === 'directory,type'
    ? String(resolution.directory)
    : undefined;
};

/**
 * Whether a `packages` entry is a registry package exactly as main's lockfile has it: the same key
 * and entry, resolved by integrity (no tarball file, folder or git). Its files are main's by that
 * integrity, so its commands are the ones main's checkout already installs.
 */
export function mainsPackage(
  key: string,
  packages: Record<string, unknown>,
  mains: Record<string, unknown>,
): boolean {
  if (!Object.hasOwn(packages, key) || !Object.hasOwn(mains, key)) return false;
  const resolution = record(record(packages[key]).resolution);
  const { tarball } = resolution;
  return (
    isDeepStrictEqual(packages[key], mains[key]) &&
    typeof resolution.integrity === 'string' &&
    !('type' in resolution) &&
    (tarball === undefined || (typeof tarball === 'string' && /^https:\/\//i.test(tarball)))
  );
}
