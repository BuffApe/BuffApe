import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type CatalogProblem, checkStrings, type Messages } from '@buffcore/i18n';
import { englishFiles, localeFileFor, readCatalog } from './catalog-files.ts';

/**
 * The screens' strings, for `ape i18n check`. One rule finds them: a product's admin and app are
 * `apps/admin` and `apps/app` (the playground's `admin` and `app`), each with its strings in
 * `src/i18n`: `en.ts` (or `<area>.en.ts`) and `<locale>.json` (`<area>.<locale>.json`) beside
 * each. Their code may also use the strings of the shell
 * it runs in (`@buffcore/admin-shell`, `@buffcore/app-shell`).
 */
const SHELLS = { admin: '@buffcore/admin-shell', app: '@buffcore/app-shell' } as const;

/** The product's screens: each surface folder with an English catalog, and its shell. */
export function screenSurfaces(root: string): { dir: string; shell: string }[] {
  return Object.entries(SHELLS).flatMap(([name, shell]) =>
    [join(root, 'apps', name), join(root, name)]
      .filter((dir) => existsSync(join(dir, 'src', 'i18n', 'en.ts')))
      .map((dir) => ({ dir, shell })),
  );
}

/** Tests and their helpers define their own words. */
const isTest = (name: string, isDir: boolean) =>
  isDir ? name === 'test' : /\.test\.tsx?$/.test(name) || name === 'testing.ts';

/** Keys the code under `dir` uses outside tests: literal first arguments of `t(…)`. */
export async function usedKeys(dirs: readonly string[]): Promise<Set<string>> {
  const keys = new Set<string>();
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      if (isTest(entry.name, entry.isDirectory())) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (/\.(ts|tsx)$/.test(entry.name)) {
        const text = await readFile(path, 'utf8');
        for (const m of text.matchAll(/\bt\(\s*['"`]([\w.-]+)['"`]/g)) keys.add(m[1] as string);
      }
    }
  };
  for (const dir of dirs) await walk(dir);
  return keys;
}

/**
 * A surface's own catalog, per language: each English file in `src/i18n` (`en.ts`, or one per
 * area as `<area>.en.ts`) and the JSON beside it for each other language (`es.json`,
 * `<area>.es.json`).
 */
async function surfaceCatalog(dir: string, locales: readonly string[]) {
  const folder = join(dir, 'src', 'i18n');
  const catalog: Record<string, Messages> & { en: Messages } = { en: {} };
  for (const name of await readdir(folder)) {
    if (name !== 'en.ts' && !name.endsWith('.en.ts')) continue;
    const file = join(folder, name);
    Object.assign(catalog.en, (await import(pathToFileURL(file).href)).default);
    for (const locale of locales.filter((l) => l !== 'en'))
      catalog[locale] = { ...catalog[locale], ...(await readCatalog(localeFileFor(file, locale))) };
  }
  return catalog;
}

/** The keys the shell's catalogs define, per language (its English files and the JSON beside each). */
async function shellKeys(dir: string, shell: string, locales: readonly string[]) {
  const keys: Record<string, Set<string>> = Object.fromEntries(
    ['en', ...locales].map((l) => [l, new Set<string>()]),
  );
  let folder: string;
  try {
    folder = dirname(createRequire(join(dir, 'package.json')).resolve(shell));
  } catch {
    return keys; // not installed: its keys are unknown, and reported as missing
  }
  while (!existsSync(join(folder, 'package.json'))) folder = dirname(folder);
  // A linked shell has its source; an installed one, only its compiled catalogs in `dist`.
  const source = existsSync(join(folder, 'src'));
  const files = await englishFiles([join(folder, source ? 'src' : 'dist')], source ? 'ts' : 'js');
  for (const [file, english] of files) {
    for (const key of english) keys.en?.add(key);
    for (const locale of locales.filter((l) => l !== 'en'))
      for (const key of Object.keys(await readCatalog(localeFileFor(file, locale))))
        keys[locale]?.add(key);
  }
  return keys;
}

/** One surface's problems: its own catalog checked, then each key its code uses defined. */
async function checkSurface(dir: string, shell: string, locales: readonly string[]) {
  const own = await surfaceCatalog(dir, locales);
  const { total, problems } = checkStrings(own, locales);
  const shellHas = await shellKeys(dir, shell, locales);
  for (const key of [...(await usedKeys([join(dir, 'src')]))].sort()) {
    if (!key.includes('.') || key in own.en) continue; // its own: checked above
    if (!shellHas.en?.has(key)) problems.push({ kind: 'missing', locale: 'en', key });
    else
      for (const locale of locales.filter((l) => l !== 'en' && !shellHas[l]?.has(key)))
        if (!(own[locale] && key in own[locale])) problems.push({ kind: 'missing', locale, key });
  }
  return { total, problems };
}

/**
 * `ape i18n check` for the screens: every key the admin's and the app's code uses is defined in
 * English and in each language the product offers, and their own catalogs are complete. The lines
 * it prints (each names its surface) and how many problems fail it (all but unused keys).
 */
export async function screenReport(
  root: string,
  locales: readonly string[],
): Promise<{ lines: string[]; blocking: number }> {
  const surfaces = screenSurfaces(root);
  if (surfaces.length === 0) return { lines: [], blocking: 0 };
  const lines: string[] = [];
  let [blocking, total] = [0, 0];
  for (const { dir, shell } of surfaces) {
    const where = relative(root, dir).replaceAll('\\', '/');
    const found = await checkSurface(dir, shell, locales);
    total += found.total;
    blocking += found.problems.filter((p: CatalogProblem) => p.kind !== 'unused').length;
    for (const p of found.problems)
      lines.push(
        `${p.kind.padEnd(12)} ${p.locale.padEnd(6)} ${p.key}  (${where}${p.detail ? `: ${p.detail}` : ''})`,
      );
  }
  const names = surfaces.map((s) => relative(root, s.dir).replaceAll('\\', '/')).join(', ');
  lines.push(
    blocking
      ? `${blocking} problem(s) in the screens' strings (${names}).\n`
      : `The screens' ${total} strings (${names}) are complete in ${locales.filter((l) => l !== 'en').join(', ') || 'English'}.`,
  );
  return { lines, blocking };
}
