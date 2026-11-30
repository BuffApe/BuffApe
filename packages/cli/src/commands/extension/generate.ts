import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { writeGeneratedFile } from '../generated-file.ts';
import type { Grants } from './grants.ts';
import { genFile, installedAt, readPackage, type Surfaces } from './surfaces.ts';

// One generated file per surface, `src/extensions.gen.ts`, from the grants in buffcore.config.ts:
// the API's imports each extension's server entry (and the packages a cloud added), the admin's
// its `./admin` entry, the app's its `./app` entry. Never edited by hand. Written as Biome would
// format it (imports by source, a list on one line when it fits), so `pnpm lint` passes as it is.

const HEAD =
  '// Written by `ape add` and `ape remove` from the extensions buffcore.config.ts grants: never edit it.';

/** Whether a package has an export (`./admin`, `./app`). */
export function hasExport(dir: string, subpath: string): boolean {
  const exported = readPackage(dir).exports;
  return typeof exported === 'object' && exported !== null && subpath in exported;
}

/** Import lines, by their source as Biome orders them. */
function imports(found: readonly { line: string; from: string }[]): string[] {
  const order = (s: string) => s.toLowerCase();
  return [...found]
    .sort((a, b) => (order(a.from) < order(b.from) ? -1 : order(a.from) > order(b.from) ? 1 : 0))
    .map((i) => i.line);
}

/** `export const extensions: T[] = [ … ];`, on one line when it fits in 100 columns. */
function list(head: string, items: readonly string[]): string {
  const line = `${head}[${items.join(', ')}];`;
  if (line.length <= 100) return line;
  return `${head}[\n${items.map((item) => `  ${item},`).join('\n')}\n];`;
}

/** The three files' text, using the grants and the installed packages' screen exports. */
export function generated(grants: Grants, dirs: Record<string, string>) {
  const keys = Object.keys(grants);
  const entries = (subpath: string) =>
    keys
      .filter(
        (key) =>
          subpath === '.' || (Object.hasOwn(dirs, key) && hasExport(dirs[key] as string, subpath)),
      )
      .map((key) => {
        const from = `${grants[key]?.package}${subpath === '.' ? '' : subpath.slice(1)}`;
        return { key, from, line: `import ${key} from '${from}';` };
      });
  const file = (
    base: { line: string; from: string },
    found: readonly { line: string; from: string }[],
    doc: string,
    tail: string,
  ) => [HEAD, ...imports([base, ...found]), '', doc, tail, ''].join('\n');
  const api = entries('.');
  const admin = entries('./admin');
  const app = entries('./app');
  return {
    api: file(
      {
        line: "import { addedPackages, type ModuleManifest } from '@buffcore/server';",
        from: '@buffcore/server',
      },
      api,
      '/** The extensions it grants, then the packages a cloud added (`.ape/added.json`, git-ignored). */',
      list('export const extensions: ModuleManifest[] = ', [
        ...api.map((i) => i.key),
        '...(await addedPackages(import.meta.url))',
      ]),
    ),
    admin: file(
      {
        line: "import type { AdminExtension } from '@buffcore/admin-shell';",
        from: '@buffcore/admin-shell',
      },
      admin,
      '/** What the extensions give the console: sections and their strings (`createAdmin`). */',
      list(
        'export const extensions: AdminExtension[] = ',
        admin.map((i) => i.key),
      ),
    ),
    app: file(
      {
        line: "import type { AppExtension } from '@buffcore/app-shell';",
        from: '@buffcore/app-shell',
      },
      app,
      "/** What the extensions give the app shell: their screens' strings (`createAppShell`). */",
      list(
        'export const extensions: AppExtension[] = ',
        app.map((i) => i.key),
      ),
    ),
  };
}

function installedGrants(api: string, grants: Grants) {
  const dirs: Record<string, string> = {};
  for (const [key, grant] of Object.entries(grants)) {
    const dir = installedAt(grant.package, api);
    if (dir) dirs[key] = dir;
  }
  return generated(grants, dirs);
}

/** Run the host's compatibility check with stale imports removed and no new imports yet. */
export async function withRepairedApi<T>(api: string, grants: Grants, check: () => Promise<T>) {
  const file = genFile(api);
  if (!existsSync(file)) return check();
  const before = await readFile(file, 'utf8');
  const imported = new Set([...before.matchAll(/^import \w+ from '([^']+)';/gm)].map((m) => m[1]));
  const known = Object.fromEntries(
    Object.entries(grants).filter(
      ([, grant]) => imported.has(grant.package) && installedAt(grant.package, api),
    ),
  );
  const next = installedGrants(api, known).api;
  if (before === next) return check();
  await writeFile(file, next);
  try {
    return await check();
  } finally {
    // Install or consent can still fail; leave the tracked file as it was until the grant is written.
    if (existsSync(file) && (await readFile(file, 'utf8')) === next) await writeFile(file, before);
  }
}

/** Write each surface's file; the paths written, from the product's root. */
export async function writeGenerated(
  root: string,
  surfaces: Surfaces,
  grants: Grants,
  existingOnly = false,
) {
  const text = installedGrants(surfaces.api, grants);
  const written: string[] = [];
  for (const surface of ['api', 'admin', 'app'] as const) {
    const dir = surfaces[surface];
    if (!dir || !existsSync(dir)) continue;
    const file = genFile(dir);
    if (existingOnly && !existsSync(file)) continue;
    await writeGeneratedFile(file, text[surface]);
    written.push(relative(root, file).replaceAll('\\', '/'));
  }
  return written;
}
