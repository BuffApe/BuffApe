// The files the design system is about: the product's `design/` folder (its theme, its components,
// its showcase) and its screens.
import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type { Theme } from '@buffcore/tokens';
import { screenSurfaces } from '../i18n-screens.ts';
import { FONT_ASSET } from './tells.ts';
import { type ThemeSources, themeSources } from './theme-sources.ts';

/** A showcase scene, as `ape design` reads it. */
export interface ShowcaseScene {
  key: string;
  surface: string;
  view: string;
}

export const designDir = (root: string) => join(root, 'design');

/** A path from the product's root, with forward slashes. */
export const fromRoot = (root: string, file: string) => relative(root, file).split(sep).join('/');

const SOURCE = /\.(ts|tsx)$/;
const TEST = /\.test\.tsx?$/;

/** One filter for source paths on disk or supplied by Git, including deleted files. */
async function sources(
  dir: string,
  skip: readonly string[] = [],
  extra: readonly string[] = [],
): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { recursive: true });
  const added = extra
    .filter((file) => file.startsWith(`${dir}${sep}`))
    .map((file) => relative(dir, file));
  const all = [...new Set([...entries, ...added].map((f) => f.split(sep).join('/')))];
  return all
    .filter((f) => SOURCE.test(f) && !TEST.test(f) && !f.endsWith('.d.ts'))
    .filter((f) => !f.split('/').some((part) => part === 'node_modules' || part === 'test'))
    .filter((f) => !skip.some((s) => f === s || f.startsWith(`${s}/`)))
    .map((f) => join(dir, f))
    .sort();
}

/** The product's own components: the source files in `design/components/`. */
export const componentFiles = (root: string) => sources(join(designDir(root), 'components'));

/**
 * The screens: each surface's `src/` (the app's and the admin's), leaving out their strings
 * (`i18n/`), their prototype wiring (`prototype/`) and the app's routes (`src/app/`).
 * Extra Git paths keep a save's deleted views in the same inventory.
 */
export async function screenFiles(root: string, extra: readonly string[] = []): Promise<string[]> {
  const surfaces = screenSurfaces(root).map((s) => join(s.dir, 'src'));
  const lists = await Promise.all(
    surfaces.map((dir) => sources(dir, ['i18n', 'prototype', 'app'], extra)),
  );
  return lists.flat();
}

/** Font evidence outside the checked TSX: CSS, the app's routes and bundled font files. */
export async function fontFiles(root: string): Promise<{ texts: string[]; assets: string[] }> {
  const surfaces = screenSurfaces(root).map(({ dir }) => dir);
  const trees = [
    join(root, 'design'),
    ...[root, ...surfaces].flatMap((dir) =>
      ['src', 'public', 'assets'].map((name) => join(dir, name)),
    ),
  ];
  const entries = async (dir: string, recursive: boolean) => {
    if (!existsSync(dir)) return [];
    return (await readdir(dir, { recursive, withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .filter((file) => !/(?:^|[\\/])(?:node_modules|test|__tests__)[\\/]/.test(file));
  };
  const [routes, ...lists] = await Promise.all([
    Promise.all(surfaces.map((dir) => sources(join(dir, 'src', 'app')))),
    ...[root, ...surfaces].map((dir) => entries(dir, false)),
    ...trees.map((dir) => entries(dir, true)),
  ]);
  const files = lists.flat();
  return {
    texts: [...routes.flat(), ...files.filter((file) => /\.css$/i.test(file))],
    assets: files.filter((file) => FONT_ASSET.test(file)),
  };
}

/** A component's name: its file's (`design/components/Card.tsx` is `Card`). */
export const componentName = (file: string) => basename(file).replace(SOURCE, '');

/** A showcase file holds a component's showcase view, not a component: `Card.showcase.tsx`. */
export const isShowcaseFile = (file: string) => /\.showcase\.tsx?$/.test(file);

/** A file to import as it is on disk now, not as an earlier import in this process left it. */
const fresh = (file: string) => `${pathToFileURL(file).href}?v=${statSync(file).mtimeMs}`;

/** Inherit the parent's loader flags, including the tsx loader the source CLI registers in bin/ape.mjs. */
export function themeLoaders(): string[] {
  const flag = /^(?:--(?:import|loader|experimental-loader|require|conditions)|-r)(?:=|$)/;
  const options = process.execArgv.filter(
    (arg, i, args) =>
      flag.test(arg) || (flag.test(args[i - 1] ?? '') && !args[i - 1]?.includes('=')),
  );
  try {
    return [...options, '--import', import.meta.resolve('tsx')];
  } catch {
    return options; // Published JavaScript uses only the loaders the product supplied.
  }
}

/** `design/theme.ts`'s `theme`; refused when the product has no `design/` theme yet. */
const loadedThemes = new Map<string, { hash: string; theme: Promise<Theme> }>();
export async function loadTheme(root: string, sources?: ThemeSources): Promise<Theme> {
  const file = join(designDir(root), 'theme.ts');
  if (!existsSync(file))
    throw new Error(
      'No design/theme.ts here: the design system lives in design/ (the ape-design-system skill).',
    );
  const snapshot = sources ?? themeSources(root);
  const earlier = loadedThemes.get(file);
  if (earlier?.hash === snapshot.hash) return earlier.theme;
  const theme = promisify(execFile)(
    process.execPath,
    [
      ...themeLoaders(),
      '--input-type=module',
      '-e',
      'const { theme } = await import(process.argv[1]); process.stdout.write(JSON.stringify(theme ?? null));',
      pathToFileURL(file).href,
    ],
    // A theme that never finishes loading fails the read instead of holding it.
    { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 60_000 },
  ).then(({ stdout }) => {
    const result = JSON.parse(stdout) as Theme | null;
    if (!result) throw new Error("design/theme.ts must export the product's theme as `theme`.");
    if (themeSources(root).hash !== snapshot.hash) throw new Error();
    return result;
  });
  loadedThemes.set(file, { hash: snapshot.hash, theme });
  return theme;
}

/** `design/showcase.ts`'s `showcase`: its scenes; none when there is no file. */
export async function loadShowcase(root: string): Promise<readonly ShowcaseScene[]> {
  const file = join(designDir(root), 'showcase.ts');
  if (!existsSync(file)) return [];
  const mod = (await import(fresh(file))) as { showcase?: ShowcaseScene[] };
  return mod.showcase ?? [];
}
