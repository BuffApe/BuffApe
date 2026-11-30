import { isBuiltin } from 'node:module';
import { dirname, extname, join } from 'node:path';
import type { Surface } from '@buffcore/config';
import { build, type Loader, type PluginBuild } from 'esbuild';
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
  builder.onResolve({ filter: /^react-native$/ }, ({ kind }) =>
    builder.resolve('react-native-web', { kind, resolveDir: dir }),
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
  const { surface, registry, roots } = entry;
  const app = surface === 'app';
  return build({
    absWorkingDir: root,
    stdin: {
      contents: [registry, ...roots]
        .map((file, index) => `export * as __snapshotRoot${index} from ${JSON.stringify(file)};`)
        .join('\n'),
      resolveDir: root,
    },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    conditions: app ? ['react-native'] : ['development', 'module'],
    mainFields: app ? ['react-native', 'browser', 'main'] : undefined,
    define: { 'import.meta.env.DEV': 'true', __DEV__: 'true' },
    jsx: 'automatic',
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
      : undefined,
    write: false,
  });
}
