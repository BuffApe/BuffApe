import { isBuiltin } from 'node:module';
import { dirname, extname, join } from 'node:path';
import type { Surface } from '@buffcore/config';
import { build, type Loader, type Metafile, type PluginBuild, transform } from 'esbuild';
import { inProse, tokenize } from './milestone-tokens.ts';
import { catalogForWalk } from './snapshot-catalog.ts';

export const loaders: Record<string, Loader> = {
  '.ts': 'ts',
  '.tsx': 'tsx',
  '.mts': 'ts',
  '.cts': 'ts',
  '.js': 'jsx',
  '.cjs': 'js',
  '.mjs': 'js',
  '.jsx': 'jsx',
  '.css': 'css',
  '.json': 'json',
};
for (const ext of 'avif bmp eot gif ico jpeg jpg mp3 mp4 ogg otf pdf png svg ttf wav webm webp woff woff2'.split(
  ' ',
))
  loaders[`.${ext}`] = 'file';

export interface SurfaceEntry {
  surface: Surface;
  dir: string;
  registry: string;
  roots: string[];
  routes: string[];
}

const namespace = 'snapshot-inputs';
const catalogEffects = 'snapshot-catalog-effects';
export const catalogInput = `${namespace}:${catalogEffects}`;
const metroEmpty = 'snapshot-metro-empty';

export const virtualInput = (name: string) =>
  name === '<stdin>' || name === `${namespace}:catalog` || name.startsWith(`${metroEmpty}:`);

function projectCatalog(
  builder: PluginBuild,
  route: string,
  catalog: string,
  project: () => Promise<string | undefined>,
) {
  builder.onResolve({ filter: /^snapshot-catalog-effects$/, namespace }, () => ({
    path: catalogEffects,
    namespace,
  }));
  builder.onResolve({ filter: /(?:^|[\\/])scenes(?:\.[cm]?tsx?)?$/ }, async (args) => {
    if (args.importer !== route || args.pluginData === namespace) return;
    const found = await builder.resolve(args.path, {
      importer: args.importer,
      resolveDir: args.resolveDir,
      kind: args.kind,
      pluginData: namespace,
    });
    return found.path === catalog && !found.suffix ? { path: 'catalog', namespace } : found;
  });
  builder.onLoad({ filter: /.*/, namespace }, async ({ path }) => {
    const contents =
      path === catalogEffects
        ? await project()
        : 'import "snapshot-catalog-effects"; export default { scenes: [], flows: [] };';
    if (contents === undefined) throw new Error();
    return { contents, resolveDir: dirname(catalog) };
  });
}

function metroWeb(builder: PluginBuild, dir: string) {
  // The stock Metro resolver gives the app one copy of each of its React singletons.
  builder.onResolve(
    {
      filter:
        /^(?:react|react-dom|react-native|react-native-web|react-native-unistyles|react-native-svg)(?:\/|$)/,
    },
    ({ path, kind, pluginData }) => {
      if (pluginData === metroEmpty) return;
      return builder.resolve(path === 'react-native' ? 'react-native-web' : path, {
        kind,
        resolveDir: dir,
        pluginData: metroEmpty,
      });
    },
  );
  // Stock Metro stubs Node builtins on the web when there is no browser implementation.
  builder.onResolve({ filter: /^node:/ }, ({ path }) => {
    if (isBuiltin(path)) return { path, namespace: metroEmpty };
  });
  builder.onLoad({ filter: /.*/, namespace: metroEmpty }, () => ({
    contents: 'module.exports = {};',
  }));
}

function surfacePlugin(
  catalog: string,
  entry: SurfaceEntry,
  read: (file: string) => Promise<Buffer>,
  unproven: Set<string>,
) {
  const route = join(dirname(entry.registry), entry.surface === 'app' ? 'scene.tsx' : 'index.tsx');
  return {
    name: namespace,
    setup(builder: PluginBuild) {
      projectCatalog(builder, route, catalog, () => read(catalog).then(catalogForWalk));
      if (entry.surface === 'app') metroWeb(builder, entry.dir);
      builder.onLoad({ filter: /.*/, namespace: 'file' }, async ({ path, suffix }) => {
        const loader = loaders[extname(path).toLowerCase()];
        if (!loader || suffix) unproven.add(path);
        if (loader) return { contents: await read(path), loader, resolveDir: dirname(path) };
      });
    },
  };
}

export function bundleSurface(
  root: string,
  catalog: string,
  entry: SurfaceEntry,
  read: (file: string) => Promise<Buffer>,
  unproven: Set<string>,
) {
  const { surface, registry, roots, routes } = entry;
  const app = surface === 'app';
  return build({
    absWorkingDir: root,
    stdin: {
      contents: [...new Set([registry, ...roots, ...routes])]
        .map((file, index) => `export * as __snapshotRoot${index} from ${JSON.stringify(file)};`)
        .join('\n'),
      resolveDir: root,
    },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    conditions: app ? [] : ['development', 'module'],
    mainFields: app
      ? ['browser', 'module', 'main']
      : ['browser', 'module', 'jsnext:main', 'jsnext', 'main'],
    define: { 'import.meta.env.DEV': 'true', __DEV__: 'true' },
    jsx: 'automatic',
    jsxDev: !app,
    ignoreAnnotations: true,
    loader: loaders,
    logLevel: 'silent',
    logOverride: {
      'unsupported-dynamic-import': 'warning',
      'unsupported-require-call': 'warning',
      'indirect-require': 'warning',
    },
    metafile: true,
    outdir: '.ape-snapshot-inputs',
    plugins: [surfacePlugin(catalog, entry, read, unproven)],
    resolveExtensions: app
      ? ['.web.tsx', '.web.ts', '.web.jsx', '.web.js', '.tsx', '.ts', '.jsx', '.js', '.json']
      : ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json'],
    write: false,
  });
}
export type Imports = Metafile['inputs'][string]['imports'];
export type SourceFiles = { read(file: string): Promise<Buffer> };

export async function code(file: string, deps: SourceFiles, format?: 'esm') {
  return (
    await transform((await deps.read(file)).toString('utf8'), {
      loader: loaders[extname(file).toLowerCase()],
      jsx: 'preserve',
      ...(format ? { format } : {}),
    })
  ).code;
}

// esbuild prints top-level import and export declarations at column zero. Check token ranges
// too: identical lines inside a template literal are not declarations.
export function reexports(source: string) {
  const tokens = tokenize(source, true);
  if (!tokens) return;
  const pattern = /^export (\*|\{[\w$\s,]+}) from ("[^"\\\n]+");$/gm;
  return [...source.matchAll(pattern)].filter(({ index }) => !inProse(tokens.prose, index));
}

/** Isolate initialization and re-export wiring without running the module. */
export async function moduleEffects(file: string, deps: SourceFiles) {
  const source = await code(file, deps, 'esm');
  const original = (await deps.read(file)).toString('utf8');
  const named = /\bexport\s*[{*]/.test(original) ? reexports(await code(file, deps)) : [];
  const stars = reexports(source);
  if (!named || !stars) return;
  const tokens = tokenize(source, true);
  if (!tokens) return;
  const list = [...source.matchAll(/^export \{[\w$\s,]+};$/gm)].filter(
    ({ index }) => !inProse(tokens.prose, index),
  );
  const body = source.split('');
  for (const { index, 0: statement } of [...stars, ...list])
    body.fill(' ', index, index + statement.length);
  const { code: effects } = await transform(body.join(''), {
    loader: 'jsx',
    jsx: 'transform',
    treeShaking: true,
    ignoreAnnotations: true,
    minifySyntax: true,
  });
  // A retained directive, declaration, or instruction is a shared effect.
  return {
    initializes: effects.split('\n').some((line) => !!line && !line.startsWith('import ')),
    exports: [...named, ...list].map(([statement]) => statement),
    defaultOnly:
      !named.length &&
      list.length === 1 &&
      /^export \{\s+[\w$]+ as default\s+};$/.test(list[0]?.[0] ?? ''),
  };
}
