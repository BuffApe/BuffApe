import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { FRAME_SIZES, type Scene, SURFACES } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import type { Response } from 'playwright-core';
import { expect, it, vi } from 'vitest';
import * as bundle from './commands/prototype/snapshot-bundle.ts';
import { loadScenes } from './commands/prototype/snapshot-command.ts';
import * as dependencies from './commands/prototype/snapshot-dependencies.ts';
import { plainData, sha256 } from './commands/prototype/snapshot-hashes.ts';
import { snapshotInputs } from './commands/prototype/snapshot-inputs.ts';
import * as registries from './commands/prototype/snapshot-registry.ts';
import * as snapshots from './commands/prototype/snapshot-scene-inputs.ts';
import { viteRequests } from './commands/prototype/snapshot-vite-inputs.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

it('binds exact Vite cache output bytes and rejects unproved helpers', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ape-vite-proof-'));
  try {
    const cache = join(root, 'node_modules/.vite/deps');
    mkdirSync(cache, { recursive: true });
    const source = join(root, 'node_modules/real.js');
    const file = join(cache, 'real.js');
    writeFileSync(file, 'export default 1;');
    writeFileSync(
      join(cache, '_metadata.json'),
      JSON.stringify({
        optimized: { real: { src: '../../real.js', file: 'real.js' } },
        chunks: {},
      }),
    );
    const runtime = new Set(['/@vite/client', '/@react-refresh']);
    const publicFile = join(root, 'public/@vite/client');
    const proof = viteRequests(root, runtime, new Set([source]), new Set([publicFile]));
    const url = (path: string) => new URL(path, 'http://localhost');
    expect(proof.tracks(url('/@vite/client'), 'script')).toBe(false);
    expect(await proof.tracks(url('/@react-refresh'), 'script')).toBe(false);
    expect(proof.tracks(url('/@anything/copied.js'), 'script')).toBe(false);
    expect(proof.tracks(url('/node_modules/.vite/deps/unknown.js'), 'script')).toBe(false);
    expect(proof.tracks(url('/node_modules/.vite/deps/real.js?v=1234'), 'script')).toBe(true);
    const hash = proof.hash();
    writeFileSync(file, 'export default 2;');
    expect(() => proof.hash(true)).toThrow();
    expect(viteRequests(root, runtime, new Set([source]), new Set()).hash()).not.toBe(hash);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('refuses a transforming request even when the sibling is in the surface graph', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ape-request-scope-'));
  try {
    const views = join(root, 'admin/src/prototype');
    mkdirSync(views, { recursive: true });
    writeFileSync(join(root, 'admin/package.json'), '{}');
    writeFileSync(
      join(views, 'views.ts'),
      'export { Own } from "./own.ts"; export { Sibling } from "./sibling.ts";',
    );
    const own = 'export const Own = () => 1;';
    const sibling = 'export const Sibling = () => 2;';
    writeFileSync(join(views, 'own.ts'), own);
    writeFileSync(join(views, 'sibling.ts'), sibling);
    const scene: Scene = {
      key: 'own',
      view: 'Own',
      title: 'Own',
      surface: 'admin',
      frame: 'desktop',
      props: {},
    };
    const { neutral } = themes;
    const url = 'http://127.0.0.1:4301';
    const inputs = await snapshotInputs(
      root,
      [scene],
      {
        root,
        looks: [neutral],
        frames: FRAME_SIZES,
        product: neutral.key,
        locales: ['en'],
        first: 'en',
        intl: new Set(),
        urls: { admin: url, app: url },
        commit: 'aaaaaaa',
        out: root,
      },
      async () => '140',
    );
    const covers = (path: string, body: string) =>
      inputs.coversRequest(scene, new URL(path, url), 'script', {
        ok: () => true,
        body: async () => Buffer.from(body),
      } as Response);
    expect(await covers('/src/prototype/own.ts', own)).toBe(true);
    expect(await covers('/src/prototype/sibling.ts?raw', sibling)).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('fingerprints real scenes with one walk per surface, through the shells and React', async () => {
  const root = resolve(import.meta.dirname, '../../../apps/playground');
  const { scenes, theme = themes.neutral } = await loadScenes(root);
  const sample = SURFACES.flatMap((surface) => {
    const views = new Map<string, Scene>();
    for (const scene of scenes)
      if (scene.surface === surface && plainData(scene)) views.set(scene.view, scene);
    return [...views.values()].slice(0, 2);
  });
  expect(sample).toHaveLength(4);
  const walk = vi.spyOn(bundle, 'bundleSurface');
  const readDependencies = dependencies.snapshotDependencies;
  const digested = new Set<string>();
  vi.spyOn(dependencies, 'snapshotDependencies').mockImplementationOnce((...args) => {
    const reader = readDependencies(...args);
    return {
      ...reader,
      digest(file) {
        digested.add(basename(file));
        return reader.digest(file);
      },
    };
  });
  const graph = vi.spyOn(snapshots, 'sceneGraph');
  const inputs = await snapshotInputs(
    root,
    sample,
    {
      root,
      looks: [theme],
      frames: FRAME_SIZES,
      product: theme.key,
      locales: ['en', 'es', 'en-XA', 'ar-XB'],
      first: 'en',
      intl: new Set(),
      urls: { app: 'http://127.0.0.1:4302', admin: 'http://127.0.0.1:4301' },
      commit: 'aaaaaaa',
      out: root,
    },
    async () => '140',
  );
  expect(walk.mock.calls.map(([, , entry]) => entry.surface).sort()).toEqual(['admin', 'app']);
  expect([...inputs.fingerprints.keys()].sort()).toEqual(sample.map(({ key }) => key).sort());
  // S1's drawing files are in every fingerprint.
  expect([...digested]).toEqual(
    expect.arrayContaining(['media-ready.ts', 'scene-look.ts', 'scene-ready.ts']),
  );
  expect(inputs.fingerprints.size).toBe(sample.length);
  expect(inputs.reuse.size).toBe(sample.length);
  const appGraph: snapshots.SceneGraph | undefined =
    await graph.mock.results[graph.mock.calls.findIndex((call) => call[2].surface === 'app')]
      ?.value;
  expect(
    appGraph?.view('ThemeTextShowcase')?.some(([file]) => file.endsWith('/theme-text.tsx')),
  ).toBe(true);
  const results = await Promise.all(walk.mock.results.map(({ value }) => value));
  for (const [i, result] of results.entries()) {
    const surface = walk.mock.calls[i]?.[2].surface;
    const files = Object.keys(result.metafile?.inputs ?? {});
    expect(files.some((file) => file.includes('/node_modules/react-dom/'))).toBe(true);
    expect(files.some((file) => file.includes(`/packages/${surface}-shell/`))).toBe(true);
  }
  const admin = sample.find((scene) => scene.surface === 'admin') as Scene;
  const font = new URL('http://127.0.0.1:4301/_fonts/InterVariable.woff2?raw');
  const response = {
    ok: () => true,
    body: async () => readFileSync(resolve(root, 'design/fonts/InterVariable.woff2')),
  } as Response;
  expect(await inputs.coversRequest(admin, font, 'script', response)).toBe(false);
  const sibling = new URL('http://127.0.0.1:4301/src/prototype/DisclosureScene.tsx?raw');
  expect(await inputs.coversRequest(admin, sibling, 'script', response)).toBe(false);
  // The console serves design/fonts/ under /_fonts/: a font it loads is a tracked input.
  const designFont = (path: string, body = 'InterVariable.woff2') =>
    inputs.coversRequest(admin, new URL(`http://127.0.0.1:4301${path}`), 'font', {
      ok: () => true,
      body: async () => readFileSync(resolve(root, 'design/fonts', body)),
    } as Response);
  expect(await designFont('/_fonts/InterVariable.woff2')).toBe(true);
  expect(await designFont('/_fonts/InterVariable.woff2', 'JetBrainsMono.woff2')).toBe(false);
  expect(await designFont('/_fonts/Missing.woff2')).toBe(false);
  expect(await designFont('/_fonts/..%2Fbuffcore.config.ts')).toBe(false);
});

/** As if a lazy view's declaration were unreadable: its import is a plain shared input. */
function hideLazyView(view: string, file: string) {
  const read = registries.registry;
  vi.spyOn(registries, 'registry').mockImplementation(async (...args) => {
    const found = await read(...args);
    if (!found) return found;
    const spec = [...found.lazy].find((path) => path.endsWith(file));
    expect(spec).toBeDefined();
    found.named.delete(view);
    found.lazy.delete(spec as string);
    return {
      ...found,
      setup: args[1].filter(({ original }) => !original || !found.lazy.has(original)),
    };
  });
}

it('keeps reusing other scenes when one lazy view is in a form the registry does not read', async () => {
  const root = resolve(import.meta.dirname, '../../../apps/playground');
  const { scenes, theme = themes.neutral } = await loadScenes(root);
  const sample = scenes.filter(
    (scene) => scene.surface === 'admin' && plainData(scene) && scene.view !== 'StudioCommunity',
  );
  hideLazyView('StudioCommunity', '/studio-community-view.tsx');
  try {
    const inputs = await snapshotInputs(
      root,
      sample.slice(0, 1),
      {
        root,
        looks: [theme],
        frames: FRAME_SIZES,
        product: theme.key,
        locales: ['en'],
        first: 'en',
        intl: new Set(),
        urls: { app: 'http://127.0.0.1:4302', admin: 'http://127.0.0.1:4301' },
        commit: 'aaaaaaa',
        out: root,
      },
      async () => '140',
      undefined,
      {},
    );
    expect(inputs.reuse.size).toBe(1);
  } finally {
    vi.restoreAllMocks();
  }
});

it('binds an unreadable lazy view to the whole graph, and reuses no scene when its files change', async () => {
  const root = resolve(import.meta.dirname, '../../../apps/playground');
  const { scenes, theme = themes.neutral } = await loadScenes(root);
  const admin = scenes.filter((scene) => scene.surface === 'admin' && plainData(scene));
  // ContentP1's files are its own (StudioCommunity's view initializes on load, so it is shared).
  const hidden = admin.find((scene) => scene.view === 'ContentP1') as Scene;
  expect(hidden).toBeDefined();
  // One scene of every other admin view: some bind their own files, others the whole graph.
  const others = [
    ...new Map(
      admin.filter(({ view }) => view !== 'ContentP1').map((scene) => [scene.view, scene]),
    ).values(),
  ];
  const sample = [hidden, ...others];
  const run = {
    root,
    looks: [theme],
    frames: FRAME_SIZES,
    product: theme.key,
    locales: ['en'],
    first: 'en',
    intl: new Set<string>(),
    urls: { app: 'http://127.0.0.1:4302', admin: 'http://127.0.0.1:4301' },
    commit: 'aaaaaaa',
    out: root,
  };
  // An edit to a file only ContentP1's view imports, without touching the disk.
  let edited = false;
  const readDependencies = dependencies.snapshotDependencies;
  vi.spyOn(dependencies, 'snapshotDependencies').mockImplementation((...args) => {
    const reader = readDependencies(...args);
    return {
      ...reader,
      digest: async (file: string) =>
        edited && file.endsWith('content-p1-history.tsx') ? 'edited' : reader.digest(file),
    };
  });
  const candidates = vi.spyOn(snapshots, 'sceneCandidates');
  // As in a run with the console's Vite server: lazy views load on demand, outside the shared setup.
  const graph = snapshots.sceneGraph;
  vi.spyOn(snapshots, 'sceneGraph').mockImplementation((...args) =>
    graph(args[0], args[1], args[2], args[3], args[4], args[5], true),
  );
  const take = async () => {
    const inputs = await snapshotInputs(root, sample, run, async () => '140', undefined, {});
    const whole = candidates.mock.results.at(-1)?.value.signature as string;
    const coarse = (scene: Scene) =>
      sha256(JSON.stringify([['coarse', whole], scene, snapshots.scenePage(run, scene)]));
    return { whole, coarse, reuse: (scene: Scene) => inputs.reuse.get(scene.key) };
  };
  try {
    const readable = await take();
    const bound = others.filter((scene) => readable.reuse(scene) !== readable.coarse(scene));
    expect(bound.length).toBeGreaterThan(0);
    expect(readable.reuse(hidden)).not.toBe(readable.coarse(hidden));
    // Readable: the edit reaches only ContentP1's own binding; the bound scenes stay reusable.
    edited = true;
    const readableEdited = await take();
    expect(readableEdited.reuse(hidden)).not.toBe(readable.reuse(hidden));
    for (const scene of bound) expect(readableEdited.reuse(scene)).toBe(readable.reuse(scene));
    edited = false;
    hideLazyView('ContentP1', '/content-p1-view.tsx');
    const unread = await take();
    // (1) No per-view binding: the unreadable view's scene binds the whole graph; others keep theirs.
    expect(unread.reuse(hidden)).toBe(unread.coarse(hidden));
    for (const scene of bound) expect(unread.reuse(scene)).not.toBe(unread.coarse(scene));
    // (2) Its files are shared inputs now: the same edit changes every scene, none is reused.
    edited = true;
    const unreadEdited = await take();
    expect(unreadEdited.whole).not.toBe(unread.whole);
    for (const scene of sample) {
      expect(unreadEdited.reuse(scene)).toBeDefined();
      expect(unreadEdited.reuse(scene)).not.toBe(unread.reuse(scene));
    }
  } finally {
    vi.restoreAllMocks();
  }
});

it('gives main (with a .env and ports) and a worktree (without one, other ports) the same fingerprint', async () => {
  const root = resolve(import.meta.dirname, '../../../apps/playground');
  const { scenes, theme = themes.neutral } = await loadScenes(root);
  const sample = [scenes.find((scene) => scene.surface === 'admin' && plainData(scene)) as Scene];
  const run = (ports: [number, number]) => ({
    root,
    looks: [theme],
    frames: FRAME_SIZES,
    product: theme.key,
    locales: ['en'],
    first: 'en',
    intl: new Set<string>(),
    urls: { app: `http://127.0.0.1:${ports[0]}`, admin: `http://127.0.0.1:${ports[1]}` },
    commit: 'aaaaaaa',
    out: root,
  });
  const fingerprint = async (ports: [number, number], environment: NodeJS.ProcessEnv) => [
    ...(
      await snapshotInputs(root, sample, run(ports), async () => '140', undefined, environment)
    ).fingerprints.values(),
  ];
  const file = join(root, '.env');
  const before = existsSync(file);
  const withoutFile = await fingerprint([50001, 50002], { VITE_LOOK: 'a' });
  expect(withoutFile).toHaveLength(1);
  try {
    if (!before) writeFileSync(file, 'PRIVATE_VALUE=one\nVITE_LOOK=a\n');
    // Main: a .env on disk, the servers on the default ports; its values are in the environment.
    expect(await fingerprint([4302, 4301], { VITE_LOOK: 'a' })).toEqual(withoutFile);
    // A value that can change the look differs.
    expect(await fingerprint([4302, 4301], { VITE_LOOK: 'b' })).not.toEqual(withoutFile);
  } finally {
    if (!before) rmSync(file, { force: true });
  }
});

it('reuses an admin scene while design/fonts is unchanged, and shoots it again when a font changes', async () => {
  const root = resolve(import.meta.dirname, '../../../apps/playground');
  const { scenes, theme = themes.neutral } = await loadScenes(root);
  const sample = [scenes.find((scene) => scene.surface === 'admin' && plainData(scene)) as Scene];
  const run = {
    root,
    looks: [theme],
    frames: FRAME_SIZES,
    product: theme.key,
    locales: ['en'],
    first: 'en',
    intl: new Set<string>(),
    urls: { app: 'http://127.0.0.1:4302', admin: 'http://127.0.0.1:4301/s/abc/' },
    commit: 'aaaaaaa',
    out: root,
  };
  const take = async (frames = FRAME_SIZES) => {
    const inputs = await snapshotInputs(
      root,
      sample,
      { ...run, frames },
      async () => '140',
      undefined,
      {},
    );
    const scene = sample[0] as Scene;
    const url = new URL('http://127.0.0.1:4301/s/abc/_fonts/ProbeSans.woff2');
    const body = async () => readFileSync(file);
    return {
      fingerprint: inputs.fingerprints.get(scene.key),
      reuse: inputs.reuse.get(scene.key),
      tracked: await inputs.coversRequest(scene, url, 'font', { ok: () => true, body } as Response),
    };
  };
  const file = join(root, 'design', 'fonts', 'ProbeSans.woff2');
  try {
    writeFileSync(file, 'font one');
    const first = await take();
    expect(first.fingerprint).toBeDefined();
    // The font request is tracked, so the report keeps the fingerprint and the scene is reused.
    expect(first.tracked).toBe(true);
    expect(await take()).toEqual(first);
    // Another desktop frame, and the console's size written in another key order, leave it alone.
    const admin = { height: FRAME_SIZES.admin.height, width: FRAME_SIZES.admin.width };
    expect(await take({ ...FRAME_SIZES, admin, desktop: { width: 1280, height: 800 } })).toEqual(
      first,
    );
    expect(
      (await take({ ...FRAME_SIZES, admin: { width: 1280, height: 800 } })).fingerprint,
    ).not.toBe(first.fingerprint);
    writeFileSync(file, 'font two');
    const second = await take();
    expect(second.fingerprint).not.toBe(first.fingerprint);
    // A design font is a shared part: every scene's own fingerprint changes too.
    expect(second.reuse).not.toBe(first.reuse);
  } finally {
    rmSync(file, { force: true });
  }
});
