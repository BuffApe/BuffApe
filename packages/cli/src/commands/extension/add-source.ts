import { existsSync } from 'node:fs';
import { isAbsolute, join, posix, relative, resolve } from 'node:path';
import { BUFFCORE_RELEASE } from '../../version.ts';
import { workspacePatterns } from '../upgrade-files.ts';
import { CatalogRefused, pickVersion } from './catalog.ts';
import { catalogSource, trustedCatalog } from './catalog-cache.ts';
import { insideRepo, releaseOf } from './catalog-installed.ts';
import type { readEditConfig } from './config-text.ts';
import type { Steps } from './steps.ts';
import { readPackage, type Surfaces } from './surfaces.ts';

/** A folder on disk (`./extensions/digest`, `C:\x`), rather than a package name. */
const isPath = (spec: string) =>
  spec.startsWith('.') || isAbsolute(spec) || existsSync(join(resolve(spec), 'package.json'));

const OUTSIDE =
  'extensions from outside the repository come only from the signed catalog. Name one it lists (ape add <name>, or <name>@<version>), or a folder inside this repository';

/** What `ape add` refuses a spec as: a tarball, a git URL, or another URL (EXTENSIONS.md). */
function refusedSource(spec: string): string | undefined {
  if (/\.(tgz|tar\.gz|tar)$/i.test(spec)) return 'a tarball';
  if (isPath(spec)) return undefined;
  if (/^(git\+|git:|git@|github:|gitlab:|bitbucket:)/i.test(spec) || /\.git(#.*)?$/i.test(spec))
    return 'a git URL';
  if (/^[a-z][a-z0-9+.-]+:/i.test(spec)) return 'a URL';
  // `owner/repo` is a git host's shorthand: a package name has a slash only after its @scope.
  if (!spec.startsWith('@') && spec.includes('/'))
    return 'a git URL (or a folder with no package.json)';
  return undefined;
}

/** What `ape add` was given: a package's name (and version), or its folder. */
export interface Wanted {
  name: string;
  version?: string;
  dir?: string;
  /** The folder is one of the workspace's packages (pnpm-workspace.yaml lists it). */
  workspace?: boolean;
}

export async function wanted(spec: string, repo: string): Promise<Wanted> {
  const refused = refusedSource(spec);
  if (refused) throw new CatalogRefused(`${spec} is ${refused}: ${OUTSIDE}.`);
  if (isPath(spec)) {
    const dir = resolve(spec);
    if (!insideRepo(repo, dir))
      throw new CatalogRefused(`${dir} is outside this repository: ${OUTSIDE}.`);
    const path = relative(repo, dir).replaceAll('\\', '/');
    const workspace = (await workspacePatterns(repo)).some((p) => posix.matchesGlob(path, p));
    return { name: readPackage(dir).name ?? spec, dir, workspace };
  }
  const at = spec.lastIndexOf('@');
  return at > 0 ? { name: spec.slice(0, at), version: spec.slice(at + 1) } : { name: spec };
}

/**
 * Any name but BuffCore's own comes from the signed catalog: the version named, or the newest
 * reviewed on the product's release; never a withdrawn one. Sets it on `want`; answers the catalog.
 */
export async function fromCatalog(
  want: Wanted,
  root: string,
  surfaces: Surfaces,
  steps: Steps,
  readCatalog: Awaited<ReturnType<typeof readEditConfig>>['catalog'],
) {
  if (want.dir || want.name.startsWith('@buffcore/')) return undefined;
  const config = readCatalog();
  const deps = { log: steps.log, ...(steps.fetchCatalog ? { fetch: steps.fetchCatalog } : {}) };
  const trusted = await trustedCatalog(root, catalogSource(config), deps);
  const release = releaseOf(surfaces.api, config.buffcore);
  want.version = pickVersion(trusted.catalog, want.name, release, want.version).version;
  steps.log(
    `${want.name}@${want.version}, from the catalog at ${trusted.url} (signed ${trusted.signedAt}).`,
  );
  return trusted.catalog;
}

/**
 * A workspace dependency installs its own dependencies; other folders use a link,
 * packages the version named or BuffCore's release.
 */
export function specFor(surface: string, want: Wanted): string {
  if (want.workspace) return 'workspace:*';
  if (want.dir) return `link:${relative(surface, want.dir).replaceAll('\\', '/')}`;
  if (want.version) return want.version;
  if (!want.name.startsWith('@buffcore/'))
    throw new Error(
      `Name its version: ape add ${want.name}@<version> (an extension is installed at one exact version).`,
    );
  // BuffCore's own extensions come at the release the product uses for its other packages.
  const deps = readPackage(surface).dependencies ?? {};
  return (
    deps['@buffcore/server'] ??
    deps['@buffcore/admin-shell'] ??
    deps['@buffcore/app-shell'] ??
    BUFFCORE_RELEASE
  );
}
