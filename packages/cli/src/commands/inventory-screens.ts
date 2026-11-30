import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { relPath, sourceFiles } from './inventory-files.ts';

export interface AppScreen {
  route: string;
  file: string;
}

export interface AdminScreen {
  path: string;
  screen: string;
  file: string;
}

/** The app's screens: each expo-router file under `src/app`, by the route it serves. */
export async function appScreens(root: string, repo: string): Promise<AppScreen[]> {
  const dir = [join(root, 'apps', 'app', 'src', 'app'), join(root, 'app', 'src', 'app')].find((d) =>
    existsSync(d),
  );
  if (!dir) return [];
  const files = (await sourceFiles(dir)).filter((f) => !/^[_+]/.test(basename(f)));
  return files
    .map((file) => ({ route: routeOf(relative(dir, file)), file: relPath(repo, file) }))
    .sort((a, b) => a.route.localeCompare(b.route));
}

/** `account/(tabs)/index.tsx` serves `/account`. */
function routeOf(file: string): string {
  const parts = file
    .replace(/\.[a-z]+$/, '')
    .split(sep)
    .flatMap((p) => p.split('/'))
    .filter((p) => !/^\(.*\)$/.test(p));
  if (parts.at(-1) === 'index') parts.pop();
  return `/${parts.join('/')}`;
}

/**
 * The admin's own sections: each item a product passes to `createAdmin({ sections })` in
 * `admin/src/main.tsx`, with the file of its screen. Sections spread in from a local file
 * (`...voiceLabSections(…)`) are read there.
 */
export async function adminScreens(root: string, repo: string): Promise<AdminScreen[]> {
  const main = [
    join(root, 'apps', 'admin', 'src', 'main.tsx'),
    join(root, 'admin', 'src', 'main.tsx'),
  ].find((f) => existsSync(f));
  if (!main) return [];
  const screens: AdminScreen[] = [];
  const seen = new Set<string>();
  const read = async (file: string) => {
    if (seen.has(file) || !existsSync(file)) return;
    seen.add(file);
    const source = await readFile(file, 'utf8');
    const imports = localImports(source, dirname(file));
    for (const [, path, screen] of source.matchAll(
      /\bpath:\s*['"]([^'"]+)['"][^{}]*?\bscreen:\s*(\w+)/g,
    )) {
      if (path && screen)
        screens.push({ path, screen, file: relPath(repo, imports.get(screen) ?? file) });
    }
    for (const [, name] of source.matchAll(/\.\.\.(\w+)/g)) {
      const from = name && imports.get(name);
      if (from) await read(from);
    }
  };
  await read(main);
  return screens;
}

/** Names imported from relative paths, by the file they come from. */
function localImports(source: string, dir: string): Map<string, string> {
  const names = new Map<string, string>();
  for (const [, named, single, spec] of source.matchAll(
    /import\s+(?:type\s+)?(?:\{([^}]*)\}|(\w+))\s+from\s+['"](\.[^'"]+)['"]/g,
  )) {
    if (!spec) continue;
    const file = withExtension(resolve(dir, spec));
    for (const name of named ? named.split(',') : [single ?? '']) {
      const local = name
        .replace(/^\s*type\s+/, '')
        .split(/\s+as\s+/)
        .at(-1)
        ?.trim();
      if (local) names.set(local, file);
    }
  }
  return names;
}

function withExtension(file: string): string {
  if (existsSync(file)) return file;
  return ['.tsx', '.ts', '.jsx', '.js'].map((ext) => file + ext).find(existsSync) ?? file;
}
