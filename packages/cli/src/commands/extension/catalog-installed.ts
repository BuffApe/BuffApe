// Every extension a product installed, checked against where extensions may come from
// (EXTENSIONS.md, "The catalog"): a folder of the repository (the product's own code, reviewed in
// its pull requests), BuffCore's own at the product's release, or the signed catalog at its
// installed version, with the lockfile's integrity as listed and not withdrawn. Those in the
// grants and those a cloud added (`.ape/added.json`) alike. An added package is a folder on the
// box that pnpm never installed, so there is no tarball to hash: its package.json's name, version
// and license are checked, and whoever unpacked it checked the tarball against the catalog.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { ProductConfig } from '@buffcore/config';
import { type AddedPackage, readAddedList } from '@buffcore/server';
import { parse } from 'yaml';
import type { JsonResult } from '../json.ts';
import { repoRoot } from '../link.ts';
import { CatalogRefused, installedProblem } from './catalog.ts';
import { type CatalogDeps, catalogSource, trustedCatalog } from './catalog-cache.ts';
import { readConfig } from './grants.ts';
import { type PackageJson, readPackage, surfacesOf } from './surfaces.ts';

/** A folder as it really is: links followed, so one inside the repository can't point out of it. */
const real = (dir: string) => (existsSync(dir) ? realpathSync(dir) : resolve(dir));

/** Whether a folder is inside the repository. */
export function insideRepo(repo: string, dir: string): boolean {
  const path = relative(real(repo), real(dir));
  return path === '' || (!path.startsWith(`..${sep}`) && path !== '..' && !isAbsolute(path));
}

const EXACT = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** The BuffCore release a product runs: its API's @buffcore/server when exact, else its pin. */
export function releaseOf(api: string, pinned: string): string {
  const spec = readPackage(api).dependencies?.['@buffcore/server'];
  return spec && EXACT.test(spec) ? spec : pinned;
}

type Locked = Record<string, { resolution?: { integrity?: string } }>;

/** The packages the repository's lockfile records, by `<name>@<version>`. */
function lockfile(repo: string): Locked {
  const file = join(repo, 'pnpm-lock.yaml');
  if (!existsSync(file)) return {};
  return (parse(readFileSync(file, 'utf8')) as { packages?: Locked } | null)?.packages ?? {};
}

/** The integrity the lockfile records for a package at a version (`sha512-…`), if it holds it. */
export function lockedIntegrity(repo: string, name: string, version: string, locked?: Locked) {
  const packages = locked ?? lockfile(repo);
  return (packages[`${name}@${version}`] ?? packages[`/${name}@${version}`])?.resolution?.integrity;
}

/** One installed extension: where it comes from, and why it is refused when it is. */
export interface CheckedExtension {
  key: string;
  package: string;
  /** `elsewhere`: none of the three (a folder outside the repository, a tarball, a range…). */
  from: 'repository' | 'buffcore' | 'catalog' | 'elsewhere';
  version?: string;
  /** Added by a cloud from outside the repository (`.ape/added.json`). */
  added?: boolean;
  refused?: string;
}

/** `ape catalog verify`'s result (and `ape deploy`'s check). */
export interface ExtensionsCheck extends JsonResult {
  /** The catalog trusted, when an extension needed one. */
  catalog: { url: string; signedAt: string; held: boolean } | null;
  extensions: CheckedExtension[];
  /** One line per extension refused, naming it and why. */
  refused: string[];
}

type Found = Omit<CheckedExtension, 'key' | 'package'> & { license?: string };

const elsewhere = (refused: string): Found => ({ from: 'elsewhere', refused });
const OUTSIDE = 'extensions from outside the repository come only from the signed catalog';

/** Where a dependency's spec says it comes from, in a surface's package.json. */
function fromSpec(
  name: string,
  spec: string,
  surface: string,
  repo: string,
  release: string,
): Found {
  if (spec.startsWith('workspace:')) return { from: 'repository' };
  const folder = /^(link|file):(.*)$/.exec(spec)?.[2];
  if (folder !== undefined) {
    const dir = resolve(surface, folder);
    if (!/\.(tgz|tar\.gz|tar)$/i.test(dir) && insideRepo(repo, dir)) return { from: 'repository' };
    return elsewhere(`${spec} is outside the repository: ${OUTSIDE}`);
  }
  if (name.startsWith('@buffcore/'))
    return spec === release
      ? { from: 'buffcore', version: spec }
      : elsewhere(`it is at ${spec}, not the product's BuffCore release ${release}`);
  if (!EXACT.test(spec)) return elsewhere(`it is at "${spec}": ${OUTSIDE}, at an exact version`);
  return { from: 'catalog', version: spec };
}

/** Where a package a cloud added comes from: its folder's package.json. */
function fromAdded(entry: AddedPackage, root: string, repo: string, release: string): Found {
  const dir = resolve(root, entry.path);
  if (insideRepo(repo, dir)) return { from: 'repository' };
  if (!existsSync(join(dir, 'package.json'))) return elsewhere(`no package at ${dir}`);
  const pkg = readPackage(dir) as PackageJson & { version?: string; license?: string };
  if (pkg.name !== entry.package)
    return elsewhere(`its folder holds ${pkg.name}, not ${entry.package}`);
  const version = pkg.version ?? '';
  if (entry.package.startsWith('@buffcore/'))
    return version === release
      ? { from: 'buffcore', version }
      : elsewhere(`it is at ${version}, not the product's BuffCore release ${release}`);
  return { from: 'catalog', version, ...(pkg.license ? { license: pkg.license } : {}) };
}

/** A granted extension, once for each different way its surfaces depend on it. */
function fromGrant(name: string, surfaces: (string | undefined)[], repo: string, release: string) {
  const found = new Map<string, Found>();
  for (const dir of surfaces) {
    const spec = dir && readPackage(dir).dependencies?.[name];
    if (!dir || !spec) continue;
    const one = fromSpec(name, spec, dir, repo, release);
    found.set(`${one.from} ${one.version} ${one.refused}`, one);
  }
  return found.size
    ? [...found.values()]
    : [elsewhere("the API doesn't depend on it: run ape add again")];
}

/** Every installed extension, each with where it comes from (or why it may not). */
async function installed(root: string) {
  const config = await readConfig(root);
  const repo = repoRoot(root);
  const surfaces = surfacesOf(root);
  const release = releaseOf(surfaces.api, config.buffcore);
  const found: (CheckedExtension & Found)[] = [];
  for (const [key, { package: name }] of Object.entries(config.extensions ?? {}))
    for (const one of fromGrant(name, [surfaces.api, surfaces.admin, surfaces.app], repo, release))
      found.push({ key, package: name, ...one });
  for (const [key, entry] of Object.entries(readAddedList(root)))
    found.push({
      key,
      package: entry.package,
      ...fromAdded(entry, root, repo, release),
      added: true,
    });
  return { config, found };
}

/** Check those from the catalog against it, setting why each is refused. */
async function againstCatalog(
  listed: (CheckedExtension & Found)[],
  root: string,
  config: ProductConfig,
  deps: CatalogDeps,
): Promise<ExtensionsCheck['catalog']> {
  const repo = repoRoot(root);
  try {
    const trusted = await trustedCatalog(root, catalogSource(config), deps);
    const locked = listed.some((e) => !e.added) ? lockfile(repo) : {};
    for (const e of listed) {
      const [name, version] = [e.package, e.version ?? ''];
      e.refused = installedProblem(
        trusted.catalog,
        e.added
          ? { name, version, license: e.license }
          : { name, version, integrity: lockedIntegrity(repo, name, version, locked) },
      );
    }
    return { url: trusted.url, signedAt: trusted.signedAt, held: trusted.held };
  } catch (error) {
    if (!(error instanceof CatalogRefused)) throw error;
    for (const e of listed) e.refused = error.message.replace(/\.$/, '');
    return null;
  }
}

/** Check every installed extension; the catalog is fetched only when one comes from it. */
export async function verifyExtensions(
  root: string,
  deps: CatalogDeps = {},
): Promise<ExtensionsCheck> {
  const { config, found } = await installed(root);
  const listed = found.filter((e) => e.from === 'catalog' && !e.refused);
  const catalog = listed.length ? await againstCatalog(listed, root, config, deps) : null;
  const extensions: CheckedExtension[] = found.map(({ license: _, refused, ...e }) =>
    refused ? { ...e, refused } : e,
  );
  const who = (e: CheckedExtension) =>
    `Extension "${e.key}" (${e.package}${e.version ? `@${e.version}` : ''})`;
  const refused = extensions.flatMap((e) => (e.refused ? [`${who(e)}: ${e.refused}.`] : []));
  return { ok: refused.length === 0, catalog, extensions, refused };
}

/** What the check says before its refusals: the catalog it trusted, and where each comes from. */
export function extensionLines(check: ExtensionsCheck): string[] {
  const { catalog, extensions } = check;
  if (!extensions.length) return ['No extension is installed: no catalog was needed.'];
  const where = (e: CheckedExtension) =>
    ({
      repository: 'the repository',
      buffcore: `BuffCore ${e.version}`,
      catalog: `the catalog at ${e.version}`,
      elsewhere: 'elsewhere',
    })[e.from];
  return [
    catalog
      ? `Trusted the catalog at ${catalog.url}, this copy signed ${catalog.signedAt}${catalog.held ? " (fetched before: the host can't be reached)" : ''}.`
      : 'No extension comes from the catalog: none was needed.',
    `Extensions: ${extensions.map((e) => `${e.key} from ${where(e)}`).join(', ')}.`,
  ];
}
