import { existsSync, statSync } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { type Loader, type Message, type Metafile, transform, version } from 'esbuild';
import { withoutComments } from './milestone-manifests.ts';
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
export const slash = (path: string) => path.replaceAll('\\', '/');
export function pathIn(root: string, file: string) {
  const name = relative(root, file);
  return !isAbsolute(name) && name !== '..' && !name.startsWith(`..${sep}`);
}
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

async function fileState(
  path: string,
): Promise<{ bytes: Buffer } | { error: unknown; lock: string }> {
  try {
    return { bytes: await readFile(path) } as const;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (!code || !['EBUSY', 'EPERM', 'EACCES'].includes(code)) throw error;
    const file = await lstat(path);
    if (!file.isFile()) throw error;
    const lock = JSON.stringify([code, file.ino, file.size, file.mtimeMs, file.ctimeMs]);
    return { error, lock };
  }
}

function cachedFiles() {
  const files = new Map<string, ReturnType<typeof fileState>>();
  const digests = new Map<string, string>();
  async function read(file: string) {
    const key = resolve(file);
    let contents = files.get(key);
    if (!contents) {
      contents = fileState(key);
      files.set(key, contents);
    }
    const state = await contents;
    if ('bytes' in state) return state.bytes;
    throw state.error;
  }

  async function digest(file: string) {
    const key = resolve(file);
    const hash = digests.get(key) ?? sha256(await read(key));
    digests.set(key, hash);
    return hash;
  }

  async function same() {
    const matches = await Promise.all(
      [...files].map(async ([file, original]) => {
        try {
          const start = await original;
          const end = await fileState(file);
          if ('bytes' in start && 'bytes' in end) return start.bytes.equals(end.bytes);
          return 'lock' in start && 'lock' in end && start.lock === end.lock;
        } catch {
          return false;
        }
      }),
    );
    return matches.every(Boolean);
  }

  return { read, digest, same, has: (file: string) => files.has(file) };
}

/** The resolver reads manifests and config even though they need not be bundle inputs. */
export async function resolutionSettings(
  root: string,
  files: readonly string[],
  deps: ReturnType<typeof snapshotDependencies>,
) {
  const checked = new Set<string>();
  const manifests = new Set<string>();
  for (const file of files) {
    for (let dir = dirname(file); pathIn(root, dir) && !checked.has(dir); dir = dirname(dir)) {
      checked.add(dir);
      for (const name of ['package.json', 'tsconfig.json', 'jsconfig.json']) {
        const path = join(dir, name);
        if (existsSync(path)) manifests.add(path);
      }
      if (dir === root) break;
    }
  }
  const resolveConfig = createRequire(join(root, 'package.json'));
  for (const file of manifests) {
    if (file.endsWith('package.json')) continue;
    const config = JSON.parse(withoutComments((await deps.read(file)).toString('utf8')));
    const extendsList: unknown[] = [config.extends ?? []].flat();
    for (const name of extendsList) {
      if (typeof name !== 'string') throw new Error();
      const extension = name.startsWith('.')
        ? [resolve(dirname(file), name), resolve(dirname(file), `${name}.json`)].find((path) =>
            statSync(path, { throwIfNoEntry: false })?.isFile(),
          )
        : resolveConfig.resolve(name, { paths: [dirname(file)] });
      if (!extension) throw new Error();
      if (manifests.size >= 2000) throw new Error();
      manifests.add(extension);
    }
  }
  return Promise.all(
    [...manifests]
      .sort()
      .map(async (file) => [slash(relative(root, file)), await deps.digest(file)]),
  );
}

const EXTENSIONS = ['mjs', 'js', 'mts', 'ts', 'jsx', 'tsx', 'cjs', 'cts', 'json', 'css'];

/** Include competing paths if the stock bundlers may prioritize them differently. */
export function resolutionAlternatives(importer: string, spec: string | undefined, target: string) {
  const ext = extname(target).slice(1);
  if (!EXTENSIONS.includes(ext)) return [];
  const address = spec?.startsWith('.') ? resolve(dirname(importer), spec) : undefined;
  if (address === target) return [];
  const base = address ?? target.slice(0, -ext.length - 1);
  const stem = base.replace(/\.(?:web|native)$/, '');
  return [stem, join(stem, 'index')]
    .flatMap((path) =>
      EXTENSIONS.flatMap((extension) =>
        ['', '.web', '.native'].map((platform) => `${path + platform}.${extension}`),
      ),
    )
    .concat(join(stem, 'package.json'))
    .filter((path) => path !== target && statSync(path, { throwIfNoEntry: false })?.isFile());
}

/** esbuild's input graph can list external TS type imports even though no JS loads them. */
export async function runtimeExternal(
  path: string,
  specifiers: readonly string[],
  read: ReturnType<typeof cachedFiles>['read'],
) {
  const loader = loaders[extname(path).toLowerCase()];
  if (loader !== 'ts' && loader !== 'tsx') return true;
  const source = (await read(path)).toString('utf8');
  const { code } = await transform(source, { loader, jsx: 'automatic' });
  return specifiers.some(
    (name) => !/^[\w@/.\-:#]+$/.test(name) || code.includes(JSON.stringify(name)),
  );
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

  const broad = async (entry: SurfaceEntry, selected: Set<string>, unproven: Set<string>) => {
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
  return { broad, assetPaths };
}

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
      const hashes = await collect.broad(entry, selected, unproven);
      if (hashes && result.metafile)
        return { files: hashes, meta: result.metafile, selected, unproven };
    } catch {
      // esbuild could not establish this surface's inputs. Draw its scenes.
      return;
    }
  }
  return {
    read: files.read,
    digest: files.digest,
    same: files.same,
    walk,
    assets: collect.assetPaths,
  };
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
