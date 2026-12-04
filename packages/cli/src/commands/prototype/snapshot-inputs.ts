import { existsSync, readdirSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parseEnv } from 'node:util';
import type { Scene, Surface } from '@buffcore/config';
import { SURFACES } from '@buffcore/config';
import { pageOptions } from './browser.ts';
import { surfaceDir } from './export.ts';
import { locale } from './messages.ts';
import { references } from './milestone-references.ts';
import { isStock } from './milestone-stock.ts';
import type { Run } from './scene.ts';
import { loaders, type SurfaceEntry } from './snapshot-bundle.ts';
import { dependencyVersion, snapshotDependencies } from './snapshot-dependencies.ts';
import { plainData, sha256 } from './snapshot-hashes.ts';

const CHECKS = [
  'browser',
  'checks',
  'fonts',
  'font-samples',
  'full-shot',
  'measure',
  'media-ready',
  'module-errors',
  'readable',
  'scene',
  'scene-check',
  'scene-load',
  'scene-look',
  'scene-ready',
  'scene-render',
  'snapshot-recovery',
  'snapshot-requests',
  'snapshot-themes',
];
const SURFACE_ROOTS = {
  admin: ['src/main.tsx', 'src/prototype/index.tsx'],
  app: ['src/app/_scene.tsx', 'src/app/_layout.tsx', 'src/prototype/scene.tsx', 'src/fonts.ts'],
} as const;
const SETTINGS = [
  'package.json',
  'tsconfig.json',
  'jsconfig.json',
  'app.json',
  'index.html',
  'public/console.json',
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
function lockfile(root: string): string[] {
  for (let dir = root; ; dir = dirname(dir)) {
    const files = existing(dir, ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock']);
    if (files.length || dirname(dir) === dir) return files;
  }
}

const publicEnvironment = (env: Record<string, string | undefined>) =>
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

export interface SnapshotInputs {
  fingerprints: ReadonlyMap<string, string>;
  same(): Promise<boolean>;
  hasAsset(scene: Scene, url: URL): boolean;
}

type Dependencies = ReturnType<typeof snapshotDependencies>;
interface SurfaceInputs {
  dir: string;
  hash: string;
  assets: ReadonlySet<string>;
  /** Where the console serves `design/fonts/` (`<base>_fonts/<name>`), and that folder. */
  fonts?: { path: string; dir: string };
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

/** The HTML can load public fonts or images without a JavaScript import. */
async function pageAssets(dir: string, read: Dependencies['read']) {
  const page = join(dir, 'index.html');
  if (!existsSync(page)) return [];
  const links = references('page', (await read(page)).toString('utf8'), page);
  if (typeof links === 'string') throw new Error();
  const publicDir = join(dir, 'public');
  return links.flatMap(([kind, url]) => {
    if (kind !== 'page' || /^(?:[\w+.-]+:|\/\/|#)/.test(url)) return [];
    const file = resolve(
      publicDir,
      decodeURIComponent(url.split(/[?#]/, 1)[0] ?? '').replace(/^\//, ''),
    );
    const path = relative(publicDir, file);
    if (isAbsolute(path) || path === '..' || path.startsWith(`..${sep}`)) return [];
    return loaders[extname(file).toLowerCase()] === 'file' && existsSync(file) ? [file] : [];
  });
}

async function surfaceEntry(root: string, surface: Surface, dependencies: Dependencies) {
  const dir = surfaceDir(root, surface);
  const registry = dir && join(dir, 'src', 'prototype', 'views.ts');
  if (!dir || !registry || !existsSync(registry)) return;
  const configuration = await toolchains(dir, surface, dependencies.read);
  if (!configuration) return;
  const page = await pageAssets(dir, dependencies.read).catch(() => undefined);
  if (!page) return;
  const assets = [...page, ...(surface === 'admin' ? designFonts(root) : [])];
  const entry: SurfaceEntry = {
    surface,
    dir,
    registry,
    roots: [...existing(dir, SURFACE_ROOTS[surface]), ...existing(root, ['design/theme.ts'])],
  };
  const settings = await settingHashes(
    root,
    [...existing(dir, SETTINGS), ...configuration, ...assets],
    dependencies,
  ).catch(() => undefined);
  if (settings) return { entry, settings, assets };
}

function hasSurfaceAsset(surface: SurfaceInputs | undefined, url: URL) {
  if (!surface) return false;
  const path = decodeURIComponent(url.pathname);
  const { fonts } = surface;
  if (fonts && path.startsWith(fonts.path))
    return surface.assets.has(join(fonts.dir, path.slice(fonts.path.length)));
  if (path.startsWith('/@fs/')) return surface.assets.has(resolve(path.slice(5)));
  const metroAsset = url.searchParams.get('unstable_path');
  if (path === '/assets/' && metroAsset)
    return surface.assets.has(resolve(surface.dir, metroAsset));
  return (
    surface.assets.has(resolve(surface.dir, `.${path}`)) ||
    surface.assets.has(resolve(surface.dir, 'public', `.${path}`))
  );
}

/** The console's `_fonts/` under the base its address names (`/`, or `/s/abc/`). */
function fontPath(address: string) {
  const base = decodeURIComponent(URL.parse(address)?.pathname ?? '/');
  return `${base.endsWith('/') ? base : `${base}/`}_fonts/`;
}

/** The surface loads its whole view registry. Scene definitions still identify individual scenes. */
export async function snapshotInputs(
  root: string,
  scenes: readonly Scene[],
  run: Run,
  browser: () => Promise<string>,
  design?: string,
  /** What the fingerprint reads public values from: the process's, or a linked run's own. */
  environment: Record<string, string | undefined> = process.env,
): Promise<SnapshotInputs> {
  const dependencies = snapshotDependencies(root, join(root, 'prototype', 'scenes.ts'));
  const inputs = new Map<Surface, SurfaceInputs>();
  const fingerprints = new Map<string, string>();
  const result = {
    fingerprints,
    same: dependencies.same,
    hasAsset: (scene: Scene, url: URL) => hasSurfaceAsset(inputs.get(scene.surface), url),
  };
  for (const surface of new Set(scenes.map((scene) => scene.surface))) {
    const setup = await surfaceEntry(root, surface, dependencies);
    if (!setup) continue;
    const files = await dependencies.walk(setup.entry);
    if (files)
      inputs.set(surface, {
        dir: setup.entry.dir,
        hash: sha256(JSON.stringify([setup.settings, files])),
        assets: new Set([...setup.assets, ...files.map(([file]) => resolve(root, file))]),
        ...(surface === 'admin' && {
          fonts: { path: fontPath(run.urls.admin), dir: join(root, 'design', 'fonts') },
        }),
      });
  }
  if (!inputs.size) return result;
  const common = await sharedSettings(root, dependencies).catch(() => undefined);
  if (!common) return result;
  const shared = sharedFingerprint(run, await browser(), common, design, environment);
  for (const scene of scenes) {
    const surface = inputs.get(scene.surface);
    if (!surface || typeof scene.view !== 'string' || !plainData(scene)) continue;
    // Each scene holds its own frame's size, in one key order: a new desktop frame re-shoots
    // only the scenes shown in it.
    const { width, height } = run.frames[scene.frame];
    const page = pageOptions({ width, height });
    fingerprints.set(scene.key, sha256(JSON.stringify([shared, surface.hash, scene, page])));
  }
  return result;
}

/**
 * The surfaces take the place of their addresses: a run's ports are its own (a worktree's are new
 * every time), and where a value changes the look it is in the public variables or a settings file.
 */
function sharedFingerprint(
  run: Run,
  browser: string,
  common: unknown,
  design: string | undefined,
  environment: Record<string, string | undefined>,
) {
  return sha256(
    JSON.stringify([
      'snapshot-inputs-v4',
      dependencyVersion,
      browser,
      run.looks,
      run.fontTheme,
      run.first,
      run.locales,
      SURFACES,
      locale(),
      design,
      process.platform,
      process.arch,
      publicEnvironment(environment),
      common,
    ]),
  );
}

async function sharedSettings(root: string, dependencies: ReturnType<typeof snapshotDependencies>) {
  const ext = import.meta.url.endsWith('.ts') ? '.ts' : '.js';
  const checks = [...CHECKS.map((name) => name + ext), 'drawn-text.js'];
  // The root `.env` is not a file input: `loadEnv` puts its values into the environment the
  // fingerprint reads, so main (which has one) and a worktree (which has none) agree.
  const settings = SETTINGS.filter((name) => !name.startsWith('.env'));
  const files = [...existing(root, [...settings, 'buffcore.config.ts']), ...lockfile(root)];
  return Promise.all([
    Promise.all(checks.map((file) => dependencies.digest(resolve(import.meta.dirname, file)))),
    settingHashes(root, files, dependencies),
  ]);
}
