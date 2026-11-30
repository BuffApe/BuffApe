import { parse } from 'yaml';
import { milestoneGit } from './milestone-git.ts';

/** pnpm hashes a store folder name longer than this (virtual-store-dir-max-length). */
const MAX_NAME = 120;
const MAX_LOCK = 64 * 1024 * 1024;

/**
 * The store folders (`node_modules/.pnpm/<folder>`) of registry packages in a commit's pnpm 9
 * lockfile at `path`, each with its package name. Only an entry keyed by a plain semver version
 * and resolved by an integrity hash alone counts. A file, link, workspace, git or tarball source,
 * a folder name pnpm would hash, or a lockfile that is missing or unreadable names nothing, so
 * such a package reaches beyond.
 */
export function registryFolders(
  root: string,
  commit: string,
  path: string,
): ReadonlyMap<string, string> {
  let lock: unknown;
  try {
    const text = milestoneGit(root, ['cat-file', 'blob', `${commit}:${path}`], undefined, MAX_LOCK);
    lock = parse(text.toString('utf8'));
  } catch {
    return new Map();
  }
  if (!record(lock) || lock.lockfileVersion !== '9.0') return new Map();
  const packages = record(lock.packages) ? lock.packages : {};
  const folders = new Map<string, string | null>();
  for (const key of Object.keys(record(lock.snapshots) ? lock.snapshots : {})) {
    const base = key.replace(/\(.*$/s, '');
    const at = base.indexOf('@', 1);
    const entry = packages[base];
    const name =
      at > 0 && SEMVER.test(key.slice(at + 1)) && record(entry) && byIntegrity(entry.resolution)
        ? base.slice(0, at)
        : null;
    const folder = storeFolder(key);
    if (!folder) continue;
    const seen = folders.get(folder);
    folders.set(folder, seen === undefined || seen === name ? name : null);
  }
  return new Map([...folders].filter((pair): pair is [string, string] => pair[1] !== null));
}

/** A registry version after `name@`: plain semver, then pnpm's peer suffix `(...)` or `_...`. */
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?(\(.*\)|_.*)?$/s;

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A registry resolution: an integrity hash and nothing else (no tarball, directory or repo). */
const byIntegrity = (value: unknown) =>
  record(value) &&
  Object.keys(value).length === 1 &&
  typeof value.integrity === 'string' &&
  /^sha\d+-[A-Za-z0-9+/]+=*$/.test(value.integrity);

/** pnpm 9's folder name for a lockfile key, or `undefined` where pnpm would hash it. */
function storeFolder(key: string): string | undefined {
  let name = key.replace(/[\\/:*?"<>|]/g, '+');
  if (name.includes('(')) name = name.replace(/\)\(/g, '_').replace(/\(/g, '_').replace(/\)$/, '');
  return name.length > MAX_NAME || name !== name.toLowerCase() ? undefined : name;
}
