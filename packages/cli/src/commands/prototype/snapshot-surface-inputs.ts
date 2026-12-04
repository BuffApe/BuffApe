import { existsSync, readdirSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { parseEnv } from 'node:util';
import type { Surface } from '@buffcore/config';
import { surfaceDir } from './export.ts';
import { isStock } from './milestone-stock.ts';
import type { SurfaceEntry } from './snapshot-bundle.ts';
import { sceneCheckFiles } from './snapshot-check-files.ts';
import type { snapshotDependencies } from './snapshot-dependencies.ts';
import { sha256 } from './snapshot-hashes.ts';
import { expoRoutes, snapshotFiles } from './snapshot-report.ts';
import { pageInputs, viteFiles } from './snapshot-vite-inputs.ts';

type Dependencies = ReturnType<typeof snapshotDependencies>;

const SURFACE_ROOTS = {
  admin: ['src/main.tsx', 'src/prototype/index.tsx', 'src/setup.ts'],
  app: [
    'src/app/_scene.tsx',
    'src/app/_scene.web.tsx',
    'src/app/_layout.tsx',
    'src/app/_layout.web.tsx',
    'src/prototype/scene.tsx',
    'src/fonts.ts',
    'src/themes.ts',
  ],
} as const;
const SHARED_ROOTS = [
  'design/theme.ts',
  'prototype/setup.ts',
  'prototype/store.ts',
  'prototype/store.tsx',
];
const SETTINGS = [
  'package.json',
  'tsconfig.json',
  'jsconfig.json',
  'app.json',
  'index.html',
  '.env',
  '.env.local',
  '.env.development',
  '.env.development.local',
];
const existing = (dir: string, paths: readonly string[]) =>
  paths.map((path) => join(dir, path)).filter(existsSync);
const TOOLCHAINS = ['vite.config', 'metro.config', 'babel.config', 'postcss.config', 'app.config']
  .flatMap((name) => ['ts', 'js', 'mts', 'mjs', 'cts', 'cjs'].map((ext) => `${name}.${ext}`))
  .concat(['.babelrc', '.babelrc.json', '.postcssrc', '.postcssrc.json']);
// The in-repository dev configs use the same resolvers as the product templates.
const BUNDLED_TOOLCHAINS: Readonly<Record<string, string>> = {
  'apps/admin/vite.config.ts': '0fe0ec6d310d92e37ab052f230ecb6b9ff7a19241061300eebf85920018a6638',
  'apps/app/metro.config.js': 'd2261b4852313fdf42fa63d97d162c691cc89757df4de8ecdff1d8bac939b117',
  'apps/app/babel.config.js': '51ba161016afa8ae07b41bb4305f1c6e71ff30d007e58fbebe0cf383bbce67c0',
};

/** esbuild can model the shipped surface configuration. A product loader may resolve differently. */
async function toolchains(
  dir: string,
  surface: Surface,
  read: ReturnType<typeof snapshotDependencies>['read'],
) {
  try {
    const files = existing(dir, TOOLCHAINS);
    for (const file of files) {
      const name = `apps/${surface}/${relative(dir, file)}`;
      const text = (await read(file)).toString('utf8').replaceAll('\r\n', '\n');
      if (!isStock(name, text) && BUNDLED_TOOLCHAINS[name] !== sha256(text)) return;
    }
    return files;
  } catch {
    return;
  }
}

/** A product inside a workspace uses the enclosing lockfile when it has none of its own. */
export function lockfile(root: string): string[] {
  for (let dir = root; ; dir = dirname(dir)) {
    const files = existing(dir, ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock']);
    if (files.length || dirname(dir) === dir) return files;
  }
}

export const publicEnvironment = (env: Record<string, string | undefined>) =>
  Object.entries(env)
    .filter(([key]) => /^(VITE_|EXPO_PUBLIC_)/.test(key))
    .sort();

async function settingHashes(
  root: string,
  files: string[],
  dependencies: ReturnType<typeof snapshotDependencies>,
) {
  return Promise.all(
    files.map(async (file) => {
      const name = relative(root, file);
      if (!/^\.env(?:\.|$)/.test(basename(file))) return [name, await dependencies.digest(file)];
      await dependencies.digest(file);
      const environment = publicEnvironment(
        parseEnv((await dependencies.read(file)).toString('utf8')),
      );
      if (environment.some(([, value]) => value?.includes('$'))) throw new Error();
      return [name, sha256(JSON.stringify(environment))];
    }),
  );
}

/** The design system's font files the console serves under `_fonts/`, as its Vite plugin lists them. */
function designFonts(root: string) {
  const dir = join(root, 'design', 'fonts');
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.(?:woff2?|ttf|otf)$/i.test(entry.name))
      .map((entry) => join(dir, entry.name))
      .sort();
  } catch {
    return [];
  }
}

/** The design font a console request under its `_fonts/` path names, when the scene knows it. */
export function designFont(root: string, base: string, url: URL, assets: ReadonlySet<string>) {
  const path = decodeURIComponent(url.pathname);
  if (url.search || !path.startsWith(base)) return;
  const file = join(root, 'design', 'fonts', path.slice(base.length));
  return assets.has(file) ? file : undefined;
}

export async function surfaceEntry(root: string, surface: Surface, dependencies: Dependencies) {
  const dir = surfaceDir(root, surface);
  const registry = dir && join(dir, 'src', 'prototype', 'views.ts');
  if (!dir || !registry || !existsSync(registry)) return;
  const configuration = await toolchains(dir, surface, dependencies.read);
  if (!configuration) return;
  const page = await pageInputs(dir, dependencies.read).catch(() => undefined);
  const routes = surface === 'app' ? await expoRoutes(dir).catch(() => undefined) : [];
  const publicFiles = await snapshotFiles(join(dir, 'public')).catch(() => undefined);
  if (!page || !routes || !publicFiles) return;
  const fonts = surface === 'admin' ? designFonts(root) : [];
  const assets = [...new Set([...page.assets, ...publicFiles, ...fonts])];
  const entry: SurfaceEntry = {
    surface,
    dir,
    registry,
    routes,
    roots: [
      ...new Set([
        ...existing(dir, SURFACE_ROOTS[surface]),
        ...existing(root, SHARED_ROOTS),
        ...page.roots,
      ]),
    ],
  };
  if (assets.some((file) => /^\.env(?:\.|$)/.test(basename(file)))) return;
  const settings = await settingHashes(
    root,
    [...existing(dir, SETTINGS), ...configuration, ...assets],
    dependencies,
  ).catch(() => undefined);
  const vite =
    surface === 'admin' && configuration.some((file) => basename(file) === 'vite.config.ts')
      ? await viteFiles(dir, dependencies).catch(() => undefined)
      : undefined;
  const metro =
    surface === 'app' &&
    configuration.some((file) => /^metro\.config\./.test(basename(file))) &&
    existsSync(join(dir, 'index.ts'));
  if (settings) {
    const index = join(dir, 'index.html');
    const document = existsSync(index) ? await dependencies.digest(index) : undefined;
    return { entry, settings: [settings, vite?.settings], assets, vite, metro, document };
  }
}

export async function sharedSettings(
  root: string,
  dependencies: ReturnType<typeof snapshotDependencies>,
) {
  // The root `.env` is not a file input: `loadEnv` puts its values into the environment the
  // fingerprint reads, so main (which has one) and a worktree (which has none) agree.
  const settings = SETTINGS.filter((name) => !name.startsWith('.env'));
  const files = [...existing(root, [...settings, 'buffcore.config.ts']), ...lockfile(root)];
  return Promise.all([
    Promise.all(sceneCheckFiles().map(dependencies.digest)),
    settingHashes(root, files, dependencies),
  ]);
}
