import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { FRAME_SIZES, type Scene, SURFACES } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import { expect, it, vi } from 'vitest';
import * as bundle from './commands/prototype/snapshot-bundle.ts';
import { loadScenes } from './commands/prototype/snapshot-command.ts';
import * as dependencies from './commands/prototype/snapshot-dependencies.ts';
import { plainData } from './commands/prototype/snapshot-hashes.ts';
import { snapshotInputs } from './commands/prototype/snapshot-inputs.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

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
  const inputs = await snapshotInputs(
    root,
    sample,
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
  );
  expect(walk.mock.calls.map(([, , entry]) => entry.surface).sort()).toEqual(['admin', 'app']);
  expect([...inputs.fingerprints.keys()].sort()).toEqual(sample.map(({ key }) => key).sort());
  expect([...digested]).toEqual(
    expect.arrayContaining(['media-ready.ts', 'scene-look.ts', 'scene-ready.ts']),
  );
  const results = await Promise.all(walk.mock.results.map(({ value }) => value));
  for (const [i, result] of results.entries()) {
    const surface = walk.mock.calls[i]?.[2].surface;
    const files = Object.keys(result.metafile?.inputs ?? {});
    expect(files.some((file) => file.includes('/node_modules/react-dom/'))).toBe(true);
    expect(files.some((file) => file.includes(`/packages/${surface}-shell/`))).toBe(true);
  }
  const admin = sample.find((scene) => scene.surface === 'admin') as Scene;
  // The console serves design/fonts/ under /_fonts/: a font it loads is a tracked input.
  const font = (path: string) => inputs.hasAsset(admin, new URL(`http://127.0.0.1:4301${path}`));
  expect(font('/_fonts/InterVariable.woff2')).toBe(true);
  expect(font('/_fonts/Missing.woff2')).toBe(false);
  expect(font('/_fonts/..%2Fbuffcore.config.ts')).toBe(false);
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
    return {
      fingerprint: inputs.fingerprints.get(scene.key),
      tracked: inputs.hasAsset(scene, url),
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
    expect((await take()).fingerprint).not.toBe(first.fingerprint);
  } finally {
    rmSync(file, { force: true });
  }
});
