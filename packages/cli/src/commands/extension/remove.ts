import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { developmentOnly, findRoot, loadEnv } from '../../project.ts';
import { importsOf } from '../boundaries.ts';
import { repoRoot } from '../link.ts';
import { readEditConfig } from './config-text.ts';
import { writeGenerated } from './generate.ts';
import { rootOf, writeGrants, writeRoot } from './grants.ts';
import { migrateAfterEdit, realSteps, type Steps } from './steps.ts';
import { setDependency, surfacesOf } from './surfaces.ts';

/** The repository's files that still import the package (a route line, say), generated ones left out. */
function importersOf(repo: string, name: string): string[] {
  let listed = '';
  try {
    listed = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
      cwd: repo,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return []; // not a git repository yet: nothing to name
  }
  const imports = (path: string) =>
    importsOf(readFileSync(join(repo, path), 'utf8')).some(
      ({ spec }) => spec === name || spec.startsWith(`${name}/`),
    );
  return listed
    .split('\n')
    .filter((path) => /\.(ts|tsx|js|mjs)$/.test(path) && !path.endsWith('.gen.ts'))
    .filter((path) => existsSync(join(repo, path)) && imports(path));
}

/**
 * `ape remove <name>`: take an extension out of the product (development only): its grant, its
 * generated imports and its dependencies. Refuses while the development database still holds its
 * tables (data never outlives the code that answers its privacy hooks); `--drop-tables` drops
 * them first, with its own down migrations.
 */
export async function remove(
  which: string,
  options: { dropTables?: boolean; migrate?: boolean },
  steps: Steps = realSteps,
  root = findRoot(),
) {
  developmentOnly(loadEnv(root), 'remove');
  steps.refuseWhileDev(root, 'remove');
  const { grants } = await readEditConfig(root);
  const key = Object.hasOwn(grants, which)
    ? which
    : Object.keys(grants).find((k) => grants[k]?.package === which);
  const grant = key ? grants[key] : undefined;
  if (!key || !grant) {
    const granted = Object.keys(grants).join(', ') || 'none';
    throw new Error(
      `No extension "${which}" is granted in buffcore.config.ts (granted: ${granted}).`,
    );
  }
  // A `root` that isn't a plain string stops here, before anything is written.
  rootOf(readFileSync(join(root, 'buffcore.config.ts'), 'utf8'));
  const surfaces = surfacesOf(root);
  await writeGenerated(root, surfaces, grants, true);
  const { held, reverted } = await steps.tables(
    root,
    key,
    Boolean(options.dropTables),
    grant.package,
  );
  if (held.length)
    throw new Error(
      `The development database still holds ${key}'s tables (${held.join(', ')}). Its data goes with its own down migrations: ape remove ${which} --drop-tables (development only), or keep it installed.`,
    );
  if (reverted.length) steps.log(`Dropped ${key}'s tables: reverted ${reverted.join(', ')}.`);

  delete grants[key];
  await writeGrants(root, grants);
  // The root goes with the package that answered it: the admin console opens at `/` again.
  await writeRoot(root, key, false);
  const written = await writeGenerated(root, surfaces, grants);
  let changed = false;
  for (const surface of [surfaces.api, surfaces.admin, surfaces.app]) {
    if (surface) changed = (await setDependency(surface, grant.package, undefined)) || changed;
  }
  const repo = repoRoot(root);
  if (changed) steps.install(repo);
  steps.log(
    `Removed "${key}" (${grant.package}): its grant and dependencies; wrote ${written.join(', ')}.`,
  );
  const still = importersOf(repo, grant.package);
  if (still.length)
    steps.log(
      `These still import ${grant.package}; delete them or that import:\n  ${still.join('\n  ')}`,
    );
  await migrateAfterEdit(root, steps, options.migrate);
}
