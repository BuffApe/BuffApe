import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { type Loader, type Message, type Metafile, version } from 'esbuild';
import { codeReferences } from './milestone-references.ts';
import {
  bundleSurface,
  catalogInput,
  loaders,
  type SurfaceEntry,
  virtualInput,
} from './snapshot-bundle.ts';
import { sha256 } from './snapshot-hashes.ts';

export const dependencyVersion = version;
const CODE_LOADERS = new Set<Loader>(['ts', 'tsx', 'js', 'jsx']);
const slash = (path: string) => path.replaceAll('\\', '/');
const assetLiteral = (url: string) => url.startsWith('data:') || url.startsWith('#');
// This loader mounts host-supplied Studio parts outside the scene. The module still contributes
// its bytes and ordinary imports. All other unresolved warnings fail the walk.
const HOST_PART_LOADER = 'app/host-part-loader';

function hostPartLoader(dir: string) {
  try {
    const require = createRequire(join(dir, 'package.json'));
    const workbench = require.resolve('@buffcore/admin-shell/workbench');
    return join(dirname(workbench), HOST_PART_LOADER + extname(workbench));
  } catch {
    return;
  }
}

function selectedInputs(meta: Metafile) {
  const outputs = Object.entries(meta.outputs);
  // The output imports omit external edges that were only used as TS types.
  if (
    outputs.some(([, output]) =>
      output.imports.some(
        ({ path, external, kind }) => external && !(kind === 'url-token' && assetLiteral(path)),
      ),
    )
  )
    return;
  const selected = new Set(
    outputs
      .filter(([file]) => /\.(?:js|css)$/.test(file))
      .flatMap(([, output]) =>
        Object.entries(output.inputs)
          .filter(([, input]) => input.bytesInOutput > 0)
          .map(([file]) => file),
      ),
  );
  // An unused JS import can emit an asset, while a used stylesheet can have a zero-byte URL edge.
  for (const file of selected)
    for (const edge of meta.inputs[file]?.imports ?? [])
      if (edge.kind === 'url-token' && !edge.external) selected.add(edge.path);
  return selected;
}

function unresolved(
  root: string,
  warning: Message,
  selected: ReadonlySet<string>,
  ignored?: string,
) {
  const file = warning.location?.file;
  if (!file) return true;
  if (!selected.has(file)) return false;
  return warning.id !== 'unsupported-dynamic-import' || resolve(root, file) !== ignored;
}

function cachedFiles() {
  const files = new Map<string, Promise<Buffer>>();
  const digests = new Map<string, string>();
  function read(file: string) {
    const key = resolve(file);
    let contents = files.get(key);
    if (!contents) {
      contents = readFile(key);
      files.set(key, contents);
    }
    return contents;
  }

  async function digest(file: string) {
    const key = resolve(file);
    const hash = digests.get(key) ?? sha256(await read(key));
    digests.set(key, hash);
    return hash;
  }

  async function same() {
    return (
      await Promise.all(
        [...digests].map(async ([file, hash]) =>
          readFile(file).then(
            (bytes) => sha256(bytes) === hash,
            () => false,
          ),
        ),
      )
    ).every(Boolean);
  }

  return { read, digest, same, has: (file: string) => files.has(file) };
}

function collectDependencies(root: string, catalog: string, files: ReturnType<typeof cachedFiles>) {
  const assets = new Map<string, Promise<string[] | undefined>>();
  function assetPaths(path: string) {
    const loader = loaders[extname(path).toLowerCase()];
    // The lockfile pins installed packages. Apply the source-level loader check to product
    // and workspace code, while preserving installed files and their imports in the hash.
    if (/(?:^|\/)node_modules\//.test(slash(path)) || !loader || !CODE_LOADERS.has(loader))
      return [];
    let cached = assets.get(path);
    if (!cached) {
      cached = files.read(path).then((bytes) => runtimeAssets(bytes.toString('utf8'), loader));
      assets.set(path, cached);
    }
    return cached;
  }

  return async (entry: SurfaceEntry, selected: Set<string>, unproven: Set<string>) => {
    // The registry and roots count even when their output has zero bytes.
    const dependencies = new Set([entry.registry, ...entry.roots]);
    if (files.has(catalog)) await files.digest(catalog);
    for (const name of selected) {
      if (virtualInput(name)) continue;
      const path = name === catalogInput ? catalog : resolve(root, name);
      if (unproven.has(path)) return;
      dependencies.add(path);
      const urls = await assetPaths(path);
      if (!urls) return;
      for (const asset of urls) dependencies.add(resolve(dirname(path), asset));
    }
    return Promise.all(
      [...dependencies]
        .sort()
        .map(async (file) => [slash(relative(root, file)), await files.digest(file)] as const),
    );
  };
}

/** Hash the same bytes esbuild reads, sharing file reads across surfaces. */
export function snapshotDependencies(root: string, catalog: string) {
  const files = cachedFiles();
  const collect = collectDependencies(root, catalog, files);
  async function walk(entry: SurfaceEntry) {
    try {
      const unproven = new Set<string>();
      const result = await bundleSurface(root, catalog, entry, files.read, unproven);
      const selected = result.metafile && selectedInputs(result.metafile);
      const ignored = hostPartLoader(entry.dir);
      if (
        !selected ||
        result.warnings.some((warning) => unresolved(root, warning, selected, ignored))
      )
        return;
      return await collect(entry, selected, unproven);
    } catch {
      // esbuild could not establish this surface's inputs. Draw its scenes.
      return;
    }
  }
  return { read: files.read, digest: files.digest, same: files.same, walk };
}

/** esbuild does not expand bundler-specific loaders or read files named by new URL(). */
function runtimeAssets(source: string, loader: Loader): string[] | undefined {
  if (
    !/\b(?:eval|Function|createRequire|importScripts|setTimeout|setInterval|constructor|Worker|SharedWorker)\b|\b(?:import|require)\s*\./.test(
      source,
    )
  )
    return [];
  if (/\brequire\s*\.\s*context\b/.test(source)) return;
  const refs = codeReferences(source, loader.endsWith('x'));
  if (typeof refs === 'string') return;
  const assets = [];
  for (const [kind, url] of refs) {
    if (kind !== 'url') continue;
    if (
      (!url.startsWith('./') && !url.startsWith('../')) ||
      loaders[extname(url).toLowerCase()] !== 'file'
    )
      return;
    assets.push(url);
  }
  return assets;
}
