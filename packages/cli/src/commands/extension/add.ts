import { existsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { extensionName } from '@buffcore/analytics';
import { uploadKindsFit } from '@buffcore/config';
import { isRootPage, type ModuleManifest, packageEntry, pagesOf } from '@buffcore/server';
import { developmentOnly, findRoot, loadEnv } from '../../project.ts';
import { track } from '../../usage.ts';
import { repoRoot } from '../link.ts';
import { fromCatalog, specFor, type Wanted, wanted } from './add-source.ts';
import { type Catalog, CatalogRefused, installedProblem } from './catalog.ts';
import { lockedIntegrity } from './catalog-installed.ts';
import { readEditConfig } from './config-text.ts';
import { hasExport, withRepairedApi, writeGenerated } from './generate.ts';
import { type Grants, readConfig, rootOf, writeGrants, writeRoot } from './grants.ts';
import { t as placesT } from './places-messages.ts';
import { promptAddedPlaces } from './places-terminal.ts';
import { preflight } from './preflight.ts';
import {
  describeAsk,
  InstallError,
  migrateAfterEdit,
  readsGenerated,
  realSteps,
  type Steps,
  t,
} from './steps.ts';
import { installedAt, readPackage, type Surfaces, setDependency, surfacesOf } from './surfaces.ts';

/** Install for the API; later refusals use undo to put its dependency back and reinstall. */
async function installForApi(want: Wanted, surfaces: Surfaces, install: () => void) {
  const file = join(surfaces.api, 'package.json');
  const original = await readFile(file);
  const lockfile = join(repoRoot(surfaces.api), 'pnpm-lock.yaml');
  const lock = existsSync(lockfile) ? await readFile(lockfile) : undefined;
  const previous = readPackage(surfaces.api).dependencies?.[want.name];
  const before = want.dir || want.version ? undefined : installedAt(want.name, surfaces.api);
  const added =
    !before && (await setDependency(surfaces.api, want.name, specFor(surfaces.api, want)));
  const undo = async () => {
    if (added && (await setDependency(surfaces.api, want.name, previous))) install();
  };
  let installing = added;
  try {
    if (added) install();
    installing = false;
    const dir = want.dir ?? installedAt(want.name, surfaces.api);
    if (!dir) throw new Error(t('extension.add.notInstalled', { name: want.name }));
    return { dir, undo };
  } catch (error) {
    let restored = true;
    if (added) {
      const results = await Promise.allSettled([
        writeFile(file, original),
        lock !== undefined ? writeFile(lockfile, lock) : rm(lockfile, { force: true }),
      ]);
      restored = results.every((result) => result.status === 'fulfilled');
    }
    if (installing && restored)
      throw new Error(
        t('extension.add.installFailed', {
          name: want.name,
          reason: error instanceof InstallError ? error.reason : String(error),
        }),
        { cause: error },
      );
    throw error;
  }
}

/** Its manifest, which must be an extension's (`undo` first when it isn't). Runs its code: checked first. */
async function manifestOf(want: Wanted, dir: string, undo: () => Promise<void>) {
  const entry = packageEntry(dir);
  const manifest = entry
    ? ((await import(pathToFileURL(entry).href)).default as ModuleManifest | undefined)
    : undefined;
  if (!manifest?.extension) {
    await undo();
    throw new Error(
      `${want.name} isn't an extension (made with defineExtension). A BuffCore feature is turned on with ape enable.`,
    );
  }
  const { uploads, ...permissions } = manifest.extension;
  if (!uploadKindsFit(uploads)) {
    await undo();
    throw new Error(t('extension.uploadKinds', { package: want.name }));
  }
  // Keep the upload ask shown at the terminal even if the loaded manifest changes during the prompt.
  return {
    ...manifest,
    extension: { ...permissions, ...(uploads === undefined ? {} : { uploads: [...uploads] }) },
  };
}

/** What was installed is what the catalog lists: the lockfile's integrity, package.json's license. */
function matchCatalog(want: Wanted, catalog: Catalog, repo: string, dir: string) {
  const { name, version = '' } = want;
  const license = (readPackage(dir) as { license?: string }).license;
  const integrity = lockedIntegrity(repo, name, version);
  return installedProblem(catalog, { name, version, integrity, license });
}

/** The surfaces that don't read their generated list yet, with what each needs. */
async function unwired(root: string, surfaces: Surfaces): Promise<string[]> {
  const at = (dir: string) => relative(root, dir).replaceAll('\\', '/') || '.';
  const lines: string[] = [];
  if (!(await readsGenerated(surfaces.api)))
    lines.push(
      `  ${at(surfaces.api)}/src/app.ts: import { extensions } from './extensions.gen.ts'; modules: [...buffcoreModules(…), ...extensions, …your own]`,
    );
  for (const [surface, call] of [
    [surfaces.admin, 'createAdmin'],
    [surfaces.app, 'createAppShell'],
  ] as const) {
    if (surface && !(await readsGenerated(surface)))
      lines.push(`  ${at(surface)}: ${call}({ …, extensions }), from './extensions.gen.ts'`);
  }
  return lines;
}

/**
 * Install a reviewed extension in development; show and confirm its grant, write its config
 * and generated imports, then migrate. `--yes` grants installation, never places approval.
 */
export async function add(
  spec: string,
  options: { yes?: boolean; migrate?: boolean },
  steps: Steps = realSteps,
  root = findRoot(),
) {
  developmentOnly(loadEnv(root), 'add');
  steps.refuseWhileDev(root, 'add');
  const surfaces = surfacesOf(root);
  const repo = repoRoot(root);
  const want = await wanted(spec, repo);
  const config = await readEditConfig(root);
  const catalog = await fromCatalog(want, root, surfaces, steps, config.catalog);
  await withRepairedApi(surfaces.api, config.grants, () =>
    preflight(want, surfaces.api, root, `${want.name}@${specFor(surfaces.api, want)}`, catalog),
  );
  const { dir, undo } = await installForApi(want, surfaces, () => steps.install(repo));
  // Before any of its code runs: what pnpm installed is the tarball the catalog reviewed.
  const mismatch = catalog && matchCatalog(want, catalog, repo, dir);
  if (mismatch) {
    await undo();
    throw new CatalogRefused(`${mismatch}: it is refused, and the install was undone.`);
  }
  const manifest = await manifestOf(want, dir, undo);
  const screens = ['./admin', './app'].filter((subpath) => hasExport(dir, subpath));
  const entries = screens.map((subpath) => `${want.name}${subpath.slice(1)}`);
  const license = (readPackage(dir) as { license?: string }).license;
  for (const line of describeAsk(want.name, manifest, entries, license)) steps.log(line);
  if (!options.yes && !steps.interactive) {
    if (manifest.extension?.places?.length) steps.log(placesT('places.terminal'));
    await undo();
    throw new Error(
      `Nobody is here to answer: run ape add ${spec} --yes to grant what it asks for.`,
    );
  }
  if (!options.yes && !(await steps.ask('Grant it?'))) {
    await undo();
    return steps.log('Nothing changed.');
  }
  await grant(root, surfaces, want, manifest, screens, steps, undo, options.migrate);
}

/** Write its grant, its screens' dependencies and the generated lists. */
async function grant(
  root: string,
  surfaces: Surfaces,
  want: Wanted,
  manifest: ModuleManifest,
  screens: string[],
  steps: Steps,
  undo: () => Promise<void>,
  migrate?: boolean,
) {
  const { grants: before } = await readEditConfig(root);
  const grants: Grants = { ...before };
  const prior = Object.hasOwn(grants, manifest.key) ? grants[manifest.key] : undefined;
  if (prior && prior.package !== want.name)
    throw new Error(
      `"${manifest.key}" is granted to ${prior.package} already: remove it first (ape remove ${manifest.key}).`,
    );
  const {
    reads,
    hosts,
    places = [],
    uploads = [],
  } = manifest.extension ?? { reads: [], hosts: [] };
  const placed = [...new Set(places.map((place) => place.host))];
  grants[manifest.key] = {
    package: want.name,
    reads: [...reads],
    hosts: [...hosts],
    ...(placed.length ? { places: placed } : {}),
    ...(uploads.length ? { uploads: [...uploads] } : {}),
  };
  const setsRoot = await claimsRoot(root, manifest).catch(async (error: unknown) => {
    await undo();
    throw error;
  });
  await writeGrants(root, grants);
  if (setsRoot) await writeRoot(root, manifest.key, true);
  try {
    await promptAddedPlaces(root, manifest, steps);
  } catch (error) {
    await writeGrants(root, before);
    if (setsRoot) await writeRoot(root, manifest.key, false);
    await undo();
    throw error;
  }
  let changed = false;
  for (const [subpath, surface] of [
    ['./admin', surfaces.admin],
    ['./app', surfaces.app],
  ] as const) {
    if (surface && screens.includes(subpath))
      changed = (await setDependency(surface, want.name, specFor(surface, want))) || changed;
  }
  if (changed) steps.install(repoRoot(root));
  const written = await writeGenerated(root, surfaces, grants);
  steps.log(`Granted "${manifest.key}" in buffcore.config.ts; wrote ${written.join(', ')}.`);
  track('extension_added', { name: extensionName(want.name) });
  await finish(root, surfaces, manifest.key, want.name, screens, steps, migrate);
}

/**
 * Whether the package answers the product's root and the paths nothing else answers (`site`) and
 * its `root` setting is still to be written: not when it names the package already (adding it
 * again), so a failed add leaves it as it was. Refused while the setting names another package.
 */
async function claimsRoot(root: string, manifest: ModuleManifest) {
  const pages =
    typeof manifest.pages === 'function'
      ? pagesOf(manifest.pages, { product: await readConfig(root) })
      : (manifest.pages ?? []);
  if (!pages.some((page) => isRootPage(page.path))) return false;
  const holder = rootOf(await readFile(join(root, 'buffcore.config.ts'), 'utf8'));
  if (holder && holder !== manifest.key)
    throw new Error(
      `"${holder}" answers the product's root already (root in buffcore.config.ts): remove it first.`,
    );
  return holder !== manifest.key;
}

/** Migrate once every surface reads its list, and say what is left for the product to do. */
async function finish(
  root: string,
  surfaces: Surfaces,
  key: string,
  name: string,
  screens: string[],
  steps: Steps,
  migrate?: boolean,
) {
  const missing = await unwired(root, surfaces);
  if (missing.length) {
    steps.log(
      ['Then read the generated lists where each surface is composed:', ...missing].join('\n'),
    );
    if (migrate !== false) return steps.log('and run ape migrate.');
  }
  await migrateAfterEdit(root, steps, migrate);
  if (screens.includes('./app') && surfaces.app) {
    const app = relative(root, surfaces.app).replaceAll('\\', '/') || '.';
    steps.log(
      `Its app screens are the product's routes, one line each (its README names them): e.g. ${app}/src/app/${key}.tsx, export { <Screen> as default } from '${name}/app';`,
    );
  }
}
