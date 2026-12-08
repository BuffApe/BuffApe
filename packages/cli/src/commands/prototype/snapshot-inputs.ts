import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Scene, Surface } from '@buffcore/config';
import { SURFACES, sceneUrl } from '@buffcore/config';
import { locale } from './messages.ts';
import type { Run } from './scene.ts';
import { dependencyVersion, pathIn, snapshotDependencies } from './snapshot-dependencies.ts';
import { plainData, sha256 } from './snapshot-hashes.ts';
import { metroInputs } from './snapshot-metro-inputs.ts';
import type { RequestCoverage } from './snapshot-requests.ts';
import { sceneCandidates, sceneGraph, scenePage } from './snapshot-scene-inputs.ts';
import { matchesBytes } from './snapshot-served-inputs.ts';
import {
  designFont,
  lockfile,
  publicEnvironment,
  sharedSettings,
  surfaceEntry,
} from './snapshot-surface-inputs.ts';
import { surfaceFile, viteRequests } from './snapshot-vite-inputs.ts';

export interface SnapshotInputs {
  /** Broad binding for completing or resuming the same run. */
  fingerprints: ReadonlyMap<string, string>;
  /** Each scene's own fingerprint: the files its view imports and the shared parts (F113d). */
  reuse: ReadonlyMap<string, string>;
  /** What every scene's picture depends on beyond its own surface (public values, settings, tools). */
  shared?: string;
  /** The inputs every scene shares (F113c), once compared: a change draws the full matrix. */
  parts?(): string | undefined;
  /** Each readable surface's own inputs: its settings and the files its views load. */
  surfaces?: ReadonlyMap<Surface, string>;
  /** The files a scene's picture is known to load (absolute paths); unset when not known. */
  files?(scene: string): ReadonlySet<string> | undefined;
  same(): Promise<boolean>;
  coversRequest: RequestCoverage;
  prepare: (launch?: (scenes: readonly Scene[]) => Promise<void>) => Promise<void>;
  runtime(force?: boolean, surface?: Surface): string | undefined;
}

interface SurfaceInputs {
  dir: string;
  hash: string;
  graph: Awaited<ReturnType<typeof sceneGraph>>;
  settings: unknown;
  pageAssets: string[];
  vite: ReturnType<typeof viteRequests> | undefined;
  whole: boolean;
  document: string | undefined;
  /** Where the console serves `design/fonts/` (`<base>_fonts/<name>`). */
  fonts?: string;
}

/** The console's `_fonts/` under the base its address names (`/`, or `/s/abc/`). */
function fontPath(address: string) {
  const base = decodeURIComponent(URL.parse(address)?.pathname ?? '/');
  return `${base.endsWith('/') ? base : `${base}/`}_fonts/`;
}

export async function snapshotInputs(
  root: string,
  scenes: readonly Scene[],
  run: Run,
  browser: () => Promise<string>,
  design?: string,
  environment: Record<string, string | undefined> = process.env,
): Promise<SnapshotInputs> {
  let version: string | undefined;
  const browserVersion = async () => (version ??= await browser());
  const read = () => readInputs(root, scenes, run, browserVersion, design, environment);
  const start = await read();
  return {
    ...start,
    async same() {
      // A fresh walk sees added resolution candidates and settings that were absent at the start.
      return (await start.same()) && start.signature() === (await read()).signature();
    },
  };
}

async function readInputs(
  root: string,
  scenes: readonly Scene[],
  run: Run,
  browser: () => Promise<string>,
  design: string | undefined,
  environment: Record<string, string | undefined>,
) {
  const catalog = join(root, 'prototype', 'scenes.ts');
  const dependencies = snapshotDependencies(root, catalog);
  const catalogBytes = existsSync(catalog) && (await dependencies.digest(catalog));
  const inputs = new Map<Surface, SurfaceInputs>();
  const fingerprints = new Map<string, string>();
  const surfaces = new Map<Surface, string>();
  const candidates = sceneCandidates(root, scenes, run, dependencies);
  let metro: ReturnType<typeof metroInputs> | undefined;
  const probes: { scene: Scene; read: () => Promise<unknown>; hash: () => string | undefined }[] =
    [];
  const result: Omit<SnapshotInputs, 'same'> & {
    signature(): string;
    same(): Promise<boolean>;
  } = {
    fingerprints,
    surfaces,
    reuse: candidates.reuse,
    parts: () => candidates.parts,
    files: (scene) => candidates.assets.get(scene),
    signature: () => JSON.stringify([[...fingerprints], candidates.signature, catalogBytes]),
    same: async () =>
      (await dependencies.same()) &&
      (await metro?.same()) !== false &&
      (await inputs.get('admin')?.vite?.same()) !== false,
    runtime: (force?: boolean, surface?: Surface) => {
      const app = metro?.hash();
      if (surface === 'app') return app;
      const vite = inputs.get('admin')?.vite?.hash(force);
      if (surface === 'admin') return vite;
      return app ? sha256(JSON.stringify([vite, app])) : vite;
    },
    coversRequest: (async (scene, url, kind, response) => {
      const surface = inputs.get(scene.surface);
      const assets = candidates.assets.get(scene.key);
      if (!surface || !assets) return false;
      if (scene.surface === 'app' && metro && ['document', 'websocket'].includes(kind))
        return metro.covers(url, kind, response);
      if (kind === 'document') {
        if (url.pathname !== '/_scene') return false;
        return (
          surface.vite?.tracks(url, kind, response) ?? matchesBytes(surface.document, response)
        );
      }
      if (metro && scene.surface === 'app' && url.pathname === '/assets/') {
        const path = url.searchParams.get('unstable_path');
        const file = path && resolve(surface.dir, path);
        if (!file || url.searchParams.size !== 1 || !assets.has(file)) return false;
        return matchesBytes(await dependencies.digest(file), response);
      }
      const font = surface.fonts && designFont(root, surface.fonts, url, assets);
      if (font) return matchesBytes(await dependencies.digest(font), response);
      const file = kind !== 'websocket' && surfaceFile(surface.dir, url, assets);
      if (file) {
        if (
          surface.vite &&
          ['script', 'stylesheet'].includes(kind) &&
          !pathIn(join(surface.dir, 'public'), file)
        )
          return !!response?.ok();
        return matchesBytes(await dependencies.digest(file), response);
      }
      if (scene.surface === 'app') return metro?.covers(url, kind, response) ?? false;
      if (kind === 'script' && !response?.ok()) return false;
      return surface.vite?.tracks(url, kind, response) ?? false;
    }) satisfies RequestCoverage,
    async prepare(launch?: (scenes: readonly Scene[]) => Promise<void>) {
      if (!probes.length) return;
      await launch?.(probes.map(({ scene }) => scene));
      await Promise.all(
        probes.map(async ({ scene, read, hash }) => {
          await read();
          if (!hash())
            for (const candidate of scenes)
              if (candidate.surface === scene.surface) candidates.reuse.delete(candidate.key);
        }),
      );
    },
  };
  for (const surface of new Set(scenes.map((scene) => scene.surface))) {
    if (surface === 'app' && environment.EXPO_METRO_NO_MAIN_FIELD_OVERRIDE) continue;
    const setup = await surfaceEntry(root, surface, dependencies);
    if (!setup) continue;
    const walked = await dependencies.walk(setup.entry);
    if (walked) {
      const graph = await sceneGraph(
        root,
        catalog,
        setup.entry,
        walked,
        dependencies,
        run.locales,
        !!setup.vite,
      );
      const first = scenes.find((scene) => scene.surface === surface);
      // An owned server fills its address during launch, after the graph is resolved.
      const page = new URL('http://127.0.0.1');
      const readAfterLaunch = (read: () => Promise<unknown>) => async () => {
        if (!first) return;
        page.href = sceneUrl(run.urls[surface], first.key, {
          theme: run.product,
          mode: 'light',
          locale: run.first,
        });
        return read();
      };
      const vite =
        setup.vite &&
        graph &&
        viteRequests(
          setup.entry.dir,
          setup.vite.runtime,
          new Set(graph.setup.map(([file]) => resolve(root, file))),
          new Set(setup.assets),
          setup.vite.files,
          page,
        );
      inputs.set(surface, {
        dir: setup.entry.dir,
        hash: sha256(JSON.stringify([setup.settings, walked.files])),
        graph,
        vite,
        whole: setup.metro,
        document: setup.document,
        settings: setup.settings,
        pageAssets: setup.assets,
        ...(surface === 'admin' && { fonts: fontPath(run.urls.admin) }),
      });
      if (first && vite)
        probes.push({ scene: first, read: readAfterLaunch(vite.prepare), hash: vite.proof });
      if (setup.metro && graph && first) {
        metro = metroInputs(
          setup.entry.dir,
          dirname(lockfile(root)[0] ?? join(root, 'package.json')),
          page,
        );
        probes.push({ scene: first, read: readAfterLaunch(metro.prepare), hash: metro.hash });
      }
    }
  }
  for (const [surface, { hash }] of inputs) surfaces.set(surface, hash);
  if (!scenes.length) return result;
  const common = await sharedSettings(root, dependencies).catch(() => undefined);
  if (!common) return result;
  const shared = sharedFingerprint(run, await browser(), common, design, environment);
  result.shared = shared;
  if (!inputs.size) return result;
  await candidates.compare(inputs, shared);
  for (const scene of scenes) {
    const surface = inputs.get(scene.surface);
    if (!surface || typeof scene.view !== 'string' || !plainData(scene)) continue;
    // Each scene holds its own frame's size: a new desktop frame re-shoots only its scenes.
    fingerprints.set(
      scene.key,
      sha256(JSON.stringify([shared, surface.hash, scene, scenePage(run, scene)])),
    );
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
      'snapshot-inputs-v5',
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
