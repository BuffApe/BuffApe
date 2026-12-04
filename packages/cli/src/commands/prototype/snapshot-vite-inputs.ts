import { existsSync, lstatSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import type { Response } from 'playwright-core';
import { references } from './milestone-references.ts';
import { loaders } from './snapshot-bundle.ts';
import { pathIn, type snapshotDependencies } from './snapshot-dependencies.ts';
import { sha256 } from './snapshot-hashes.ts';
import { matchesBytes, servedBytes } from './snapshot-served-inputs.ts';
import { viteFsFile, viteFsPath } from './vite-fs-path.ts';

type Dependencies = ReturnType<typeof snapshotDependencies>;

export async function pageInputs(dir: string, read: Dependencies['read']) {
  const page = join(dir, 'index.html');
  const assets: string[] = [];
  const roots: string[] = [];
  if (!existsSync(page)) return { assets, roots };
  const links = references('page', (await read(page)).toString('utf8'), page);
  if (typeof links === 'string') throw new Error();
  for (const [kind, url] of links) {
    if (/^(?:[\w+.-]+:|\/\/|#)/.test(url)) continue;
    const name = decodeURIComponent(url.split(/[?#]/, 1)[0] ?? '').replace(/^\//, '');
    const file = resolve(dir, name);
    if (!pathIn(dir, file)) throw new Error();
    const loader = loaders[extname(file).toLowerCase()];
    const found = [file, join(dir, 'public', name)].filter(existsSync);
    if (kind === 'page' && loader === 'file') assets.push(...found);
    else if (loader || kind === 'module') {
      const [root] = found;
      if (!root || found.length !== 1 || !loader) throw new Error();
      roots.push(root);
    }
  }
  return { assets, roots };
}

export function surfaceFile(dir: string, url: URL, assets: ReadonlySet<string>) {
  const path = decodeURIComponent(url.pathname);
  // Vite marks JS asset imports and gives refreshed URLs a numeric cache stamp.
  if (url.search && !/^\?(?:import(?:&t=\d+)?|t=\d+)$/.test(url.search)) return;
  const outside = viteFsFile(path);
  const files = outside
    ? [outside]
    : [resolve(dir, `.${path}`), resolve(dir, 'public', `.${path}`)];
  const found = files.filter((file) => assets.has(file));
  return found.length === 1 ? found[0] : undefined;
}

export async function viteFiles(dir: string, deps: Dependencies) {
  const require = createRequire(join(dir, 'package.json'));
  const client = join(dirname(require.resolve('vite/package.json')), 'dist/client');
  const react = require.resolve('@vitejs/plugin-react');
  const runtime = {
    '/@vite/client': join(client, 'client.mjs'),
    '/@vite/env': join(client, 'env.mjs'),
    '/@react-refresh': join(dirname(react), 'refresh-runtime.js'),
  };
  const settings = await Promise.all(
    [...Object.values(runtime), require.resolve('vite'), react].map(async (file) => [
      relative(dir, file),
      await deps.digest(file),
    ]),
  );
  return {
    runtime: new Set(Object.keys(runtime)),
    settings,
    files: [runtime['/@vite/env']],
  };
}

const OPTIMIZED = '/node_modules/.vite/deps/';
const outputName = /^[a-zA-Z0-9_@.-]+\.js$/;
type Entry = { file?: unknown; src?: unknown };

function readCache(folder: string, files: ReadonlySet<string>) {
  const metadata = readFileSync(join(folder, '_metadata.json'));
  const data: { optimized?: Record<string, Entry>; chunks?: Record<string, Entry> } = JSON.parse(
    metadata.toString('utf8'),
  );
  if (!data.optimized || !data.chunks) throw new Error();
  const outputs = new Map<string, string>();
  const verified = new Set<string>();
  function add(entry: Entry) {
    const name = entry.file;
    if (typeof name !== 'string' || !outputName.test(name) || basename(name) !== name)
      throw new Error();
    const file = join(folder, name);
    if (!lstatSync(file).isFile()) throw new Error();
    outputs.set(name, sha256(readFileSync(file)));
    return name;
  }
  for (const entry of Object.values(data.optimized)) {
    const name = add(entry);
    if (typeof entry.src === 'string' && files.has(resolve(folder, entry.src))) verified.add(name);
  }
  for (const entry of Object.values(data.chunks)) verified.add(add(entry));
  return {
    outputs,
    verified,
    hash: sha256(JSON.stringify([sha256(metadata), [...outputs].sort()])),
  };
}

/** Bind the scripts that Vite actually serves, including the bytes of its generated output. */
export function viteRequests(
  dir: string,
  runtime: ReadonlySet<string>,
  modules: ReadonlySet<string>,
  assets: ReadonlySet<string>,
  runtimeFiles: readonly string[] = [],
  page?: URL,
) {
  const folder = join(dir, OPTIMIZED);
  const paths = [...runtime, ...runtimeFiles.map(viteFsPath)];
  async function readRuntime() {
    if (!page) return;
    const html = await servedBytes(page, 'html', 15_000);
    if (!html) return;
    const helpers = new Map<string, string>();
    let client: string | undefined;
    let token: string | undefined;
    await Promise.all(
      paths.map(async (path) => {
        const script = await servedBytes(new URL(path, page), 'javascript', 15_000).catch(
          () => undefined,
        );
        if (!script) return;
        helpers.set(path, sha256(script));
        if (path === '/@vite/client') {
          client = script.toString('utf8');
          token = /^const wsToken = "([\w-]+)";$/m.exec(client)?.[1];
        }
      }),
    );
    if (!token || !client || !helpers.has('/@react-refresh')) return;
    // Keep byte equality within a capture. Across runs, Vite's stamped entry and HMR
    // connection values still name the same verified files and transport.
    const stablePage = html
      .toString('utf8')
      .replace(
        /(<script type="module" src=")(\/[^"?]+)\?t=\d+("\s*><\/script>)/g,
        (tag, before, path, after) =>
          surfaceFile(dir, new URL(path, page), modules) ? `${before}${path}${after}` : tag,
      );
    const stableClient = sha256(
      client
        .replace(/^const wsToken = "[\w-]+";$/m, 'const wsToken = "";')
        .replace(
          /^(const (?:serverHost|directSocketHost) = )"(?:localhost|127\.0\.0\.1|\[::1\]):\d+\/";$/gm,
          '$1"";',
        )
        .replace(/\n\/\/# sourceMappingURL=data:application\/json;base64,[\w+/=]+\s*$/, ''),
    );
    const stableHelpers = [...helpers].map(([path, digest]) => [
      path,
      path === '/@vite/client' ? stableClient : digest,
    ]);
    return {
      html: sha256(html),
      helpers,
      token,
      actual: sha256(JSON.stringify([sha256(html), [...helpers].sort()])),
      key: sha256(JSON.stringify([sha256(stablePage), stableHelpers.sort()])),
    };
  }
  const safeRuntime = () => readRuntime().catch(() => undefined);
  let reference: Awaited<ReturnType<typeof readRuntime>>;
  const observed = new Map<string, string>();
  let stamp: number | undefined;
  let cache: ReturnType<typeof readCache> | undefined;
  function load(force = false) {
    try {
      const time = statSync(join(folder, '_metadata.json')).mtimeMs;
      if (force || time !== stamp) cache = readCache(folder, modules);
      stamp = time;
    } catch {
      stamp = undefined;
      cache = undefined;
    }
    return cache;
  }
  return {
    async prepare() {
      reference = await safeRuntime();
    },
    proof: () => reference?.key,
    async same() {
      return !reference || reference.actual === (await safeRuntime())?.actual;
    },
    hash(force = false) {
      const result = load(force);
      if ([...observed].some(([name, hash]) => result?.outputs.get(name) !== hash))
        throw new Error();
      return reference ? sha256(JSON.stringify([reference.key, result?.hash])) : result?.hash;
    },
    tracks(url: URL, kind: string | undefined, response?: Response) {
      const path = decodeURIComponent(url.pathname);
      if (assets.has(resolve(dir, 'public', `.${path}`))) return false;
      if (kind === 'document') return path === '/_scene' && matchesBytes(reference?.html, response);
      if (kind === 'websocket')
        return path === '/' && !!reference?.token && url.search === `?token=${reference.token}`;
      if (kind === 'fetch' && path === '/console.json' && !url.search)
        return matchesBytes(reference?.html, response);
      if (kind !== 'script') return false;
      if (paths.includes(path))
        return !url.search && matchesBytes(reference?.helpers.get(path), response);
      if (!path.startsWith(OPTIMIZED) || !/^\?v=[a-f0-9]+$/.test(url.search)) return false;
      const name = path.slice(OPTIMIZED.length);
      const result = load();
      const hash = result?.outputs.get(name);
      if (!hash || !result?.verified.has(name)) return false;
      if (!observed.has(name)) {
        if (sha256(readFileSync(join(folder, name))) !== hash) return false;
        observed.set(name, hash);
      }
      return observed.get(name) === hash;
    },
  };
}
