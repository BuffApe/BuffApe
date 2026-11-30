import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { ModuleManifest } from '@buffcore/server';
import { importsOf, type Owned, type Reach, type Resolve } from './boundaries.ts';
import { resolver } from './check-boundaries.ts';
import { packageFolder } from './compatible-files.ts';
import { usedKeys } from './i18n-screens.ts';
import { filesUnder, sourceFiles } from './inventory-files.ts';

export interface TextSnapshot {
  files: ReadonlyMap<string, string>;
  allFiles: readonly string[];
  packageText: string;
  used: ReadonlySet<string>;
  resolve: Resolve;
}
export interface Host {
  composition?: import('@buffcore/server').Composition;
  owners?: { packages: Owned[]; hosts: string[]; root: string; repo: string; added: Reach[] };
}

/** Finish every filesystem read used by a check before starting any candidate child. */
export async function snapshot(dir: string, host: Host): Promise<TextSnapshot> {
  const files = new Map((await sourceFiles(dir)).map((file) => [file, readFileSync(file, 'utf8')]));
  const resolutions = new Map<string, string | undefined>();
  const resolve = resolver(host.owners?.hosts ?? []);
  for (const [file, text] of files)
    for (const { spec } of importsOf(text))
      resolutions.set(`${file}\0${spec}`, resolve(spec, file));
  return {
    files,
    allFiles: filesUnder(dir),
    packageText: readFileSync(join(packageFolder(dir), 'package.json'), 'utf8'),
    used: await usedKeys([dir]),
    resolve: (spec, file) => resolutions.get(`${file}\0${spec}`),
  };
}

export function snapshotHasTests(text: TextSnapshot): boolean {
  const script = JSON.parse(text.packageText).scripts?.test;
  return (
    typeof script === 'string' &&
    script.trim().length > 0 &&
    text.allFiles.some((file) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(file))
  );
}

interface CandidateSettings {
  schema?: ModuleManifest['settings'];
  given?: Readonly<Record<string, unknown>>;
}

/** Identify the candidate from the trusted composition or grant, never share other packages' settings. */
export function candidateSettings(
  dir: string,
  host: Host,
  packageText: string,
  key?: string,
): CandidateSettings {
  const normalized = (path: string) =>
    process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
  const folder = normalized(packageFolder(dir));
  const owner = host.owners?.packages.find(
    (p) => (!key || p.key === key) && normalized(packageFolder(p.dir)) === folder,
  );
  const name = JSON.parse(packageText).name;
  const granted = Object.entries(host.composition?.product.extensions ?? {}).find(
    ([, grant]) => grant.package === name,
  )?.[0];
  const ownKey = key ?? owner?.key ?? granted;
  const given = ownKey === undefined ? undefined : host.composition?.settings?.[ownKey];
  return {
    schema: host.composition?.modules.find((m) => m.key === owner?.key)?.settings,
    ...(ownKey !== undefined && given !== undefined ? { given: { [ownKey]: given } } : {}),
  };
}
