import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { englishFiles, localeFileFor, readCatalog } from './catalog-files.ts';
import { installedAt } from './extension/surfaces.ts';

export interface CatalogFile {
  file: string;
  keys: string[];
  locales: Record<string, Record<string, string>>;
}
export interface CatalogPlan {
  own: CatalogFile[];
  dependencies: CatalogFile[];
  used: string[];
}

async function capture(
  file: string,
  keys: Set<string>,
  locales: readonly string[],
): Promise<CatalogFile> {
  const messages: CatalogFile['locales'] = {};
  for (const locale of locales.filter((l) => l !== 'en'))
    messages[locale] = await readCatalog(localeFileFor(file, locale));
  return { file, keys: [...keys], locales: messages };
}

/** Discovery, used keys, dependencies and translated JSON are frozen before candidate imports. */
export async function catalogPlan(
  dir: string,
  source: boolean,
  packageText: string,
  used: ReadonlySet<string>,
  locales: readonly string[],
): Promise<CatalogPlan> {
  const own: CatalogFile[] = [];
  for (const [file, keys] of await englishFiles([dir], source ? 'ts' : 'js'))
    own.push(await capture(file, keys, locales));
  const dependencies: CatalogFile[] = [];
  const pkg = JSON.parse(packageText);
  for (const name of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies })) {
    const dependency = installedAt(name, dir);
    if (!dependency) continue;
    for (const [file, keys] of await englishFiles(
      [dependency],
      existsSync(join(dependency, 'src')) ? 'ts' : 'js',
    ))
      if ([...used].some((key) => keys.has(key)))
        dependencies.push(await capture(file, keys, locales));
  }
  return { own, dependencies, used: [...used] };
}
