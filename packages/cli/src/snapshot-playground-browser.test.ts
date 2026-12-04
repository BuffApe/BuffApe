import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Scene } from '@buffcore/config';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as pages from './commands/prototype/browser.ts';
import * as renderer from './commands/prototype/scene.ts';
import { SceneRenderError } from './commands/prototype/scene-render.ts';
import { takeSnapshot } from './commands/prototype/snapshot.ts';
import { pinSnapshotCheckout } from './commands/prototype/snapshot-checkout.ts';
import { loadScenes } from './commands/prototype/snapshot-command.ts';
import { hostGitSync } from './commands/safe-git.ts';
import { oneHeavyBrowserSuite } from './test/playground-run-lock.ts';
import { chromiumInstalled } from './test/prototype-browser.ts';
import { startWeb } from './test/prototype-web.ts';

const workspace = resolve(import.meta.dirname, '../../..');
const playground = join(workspace, 'apps/playground');

// Give this real playground copy an isolated optimizer cache and the workspace's existing install.
async function linkDependencies(from: string, to: string) {
  await mkdir(to, { recursive: true });
  for (const name of await readdir(from)) {
    if (name.startsWith('.')) continue;
    const source = join(from, name);
    const target = join(to, name);
    if (name.startsWith('@')) await linkDependencies(source, target);
    else await symlink(await realpath(source), target, 'junction');
  }
}

async function playgroundFixture(folder: string) {
  const root = join(folder, 'apps/playground');
  await cp(playground, root, {
    recursive: true,
    filter: (path) =>
      !/^(?:node_modules|snapshots|dist|\.turbo|\.env(?:\.|$))/.test(basename(path)),
  });
  for (const file of [
    'tsconfig.base.json',
    'pnpm-lock.yaml',
    'package.json',
    'pnpm-workspace.yaml',
  ])
    await cp(join(workspace, file), join(folder, file));
  await symlink(join(workspace, 'packages'), join(folder, 'packages'), 'junction');
  await symlink(join(workspace, 'node_modules'), join(folder, 'node_modules'), 'junction');
  await linkDependencies(join(playground, 'node_modules'), join(root, 'node_modules'));
  await linkDependencies(join(playground, 'admin/node_modules'), join(root, 'admin/node_modules'));
  await linkDependencies(join(playground, 'app/node_modules'), join(root, 'app/node_modules'));
  await writeFile(join(root, '.gitignore'), 'node_modules\nprototype/snapshots/**/*.png\n');
  const git = (...args: string[]) => hostGitSync(root, args).trim();
  git('init', '-q');
  git('config', 'user.name', 'Fixture');
  git('config', 'user.email', 'fixture@example.test');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.autocrlf', 'false');
  const save = () => {
    git('add', '.');
    git('commit', '--allow-empty', '-qm', 'fixture');
  };
  save();
  return { root, git, save };
}

type DevServer = {
  listen(): Promise<void>;
  close(): Promise<void>;
  resolvedUrls?: { local: string[] };
};

async function localVite(root: string, folder: string) {
  const admin = join(root, 'admin');
  const require = createRequire(join(admin, 'package.json'));
  const { createServer } = (await import(pathToFileURL(require.resolve('vite')).href)) as {
    createServer(options: unknown): Promise<DevServer>;
  };
  const server = await createServer({
    root: admin,
    envFile: false,
    logLevel: 'silent',
    server: {
      host: '127.0.0.1',
      port: 0,
      fs: { allow: [folder, workspace, dirname(await realpath(join(workspace, 'node_modules')))] },
    },
  });
  await server.listen();
  return server;
}

function viteAddress(server: DevServer) {
  const address = server.resolvedUrls?.local[0];
  if (!address) throw new Error('Vite did not start');
  return new URL(address).origin;
}

describe.skipIf(!chromiumInstalled)('snapshots from the stock playground', () => {
  oneHeavyBrowserSuite();
  let folder = '';
  let server: DevServer | undefined;
  let fixture: Awaited<ReturnType<typeof playgroundFixture>>;
  let all: Awaited<ReturnType<typeof loadScenes>>;
  let trio: Scene[];
  let url: string;
  let web: Awaited<ReturnType<typeof startWeb>> | undefined;
  let error: Error | undefined;
  const draws: string[] = [];
  const snapScene = renderer.snapScene;

  beforeAll(async () => {
    vi.stubEnv('NODE_ENV', 'development');
    folder = await realpath(await mkdtemp(join(tmpdir(), 'ape-stock-vite-')));
    fixture = await playgroundFixture(folder);
    all = await loadScenes(fixture.root);
    trio = ['admin-notes', 'disclosure-closed', 'design-ui-theme-text'].map((key) => {
      const scene = all.scenes.find((row) => row.key === key);
      if (!scene) throw new Error(`Missing playground scene ${key}`);
      return scene;
    });
    server = await localVite(fixture.root, folder);
    url = viteAddress(server);
  }, 120_000);

  beforeEach(() => {
    error = undefined;
    draws.length = 0;
    vi.spyOn(renderer, 'snapScene').mockImplementation(async (browser, scene, run, signal) => {
      draws.push(scene.key);
      if (error && scene.key === 'disclosure-closed') throw error;
      return snapScene(browser, scene, run, signal);
    });
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    vi.unstubAllEnvs();
    await web?.close();
    await server?.close();
    if (folder) await rm(folder, { recursive: true, force: true, maxRetries: 3 });
  });

  const options = (scenes: Scene[] = trio) => ({
    root: fixture.root,
    dir: join(fixture.root, 'prototype/snapshots'),
    commit: fixture.git('rev-parse', '--short', 'HEAD'),
    dirty: () => false,
    urls: { app: web?.url ?? url, admin: url },
    scenes: { ...all, scenes, flows: [] },
    locales: scenes.some(({ surface }) => surface === 'app') ? ['en', 'es'] : ['en'],
    pages: 1 as const,
  });
  const pair = () => options(trio.slice(0, 2));

  it('draws one and reuses two after a leaf edit, then draws zero when unchanged', async () => {
    web = await startWeb(join(fixture.root, 'app'), folder);
    const first = await takeSnapshot(options());
    expect(first.problems).toEqual([]);
    expect(draws).toHaveLength(3);
    fixture.save();
    draws.length = 0;
    const leaf = join(fixture.root, 'admin/src/prototype/DisclosureScene.tsx');
    const original = await readFile(leaf, 'utf8');
    await writeFile(
      leaf,
      original.replace(
        "height: '100%'",
        "height: '100%', borderBlockStart: '10px solid currentColor'",
      ),
    );
    fixture.save();
    const changed = await takeSnapshot(options());
    expect(draws).toEqual(['disclosure-closed']);
    const copied = changed.scenes.filter((scene) => scene.reusedFrom);
    expect(copied).toHaveLength(2);
    for (const scene of copied)
      expect(scene.screenshotHashes).toEqual(
        first.scenes.find(({ key }) => key === scene.key)?.screenshotHashes,
      );
    expect(
      changed.scenes.find(({ key }) => key === 'disclosure-closed')?.screenshotHashes,
    ).not.toEqual(first.scenes.find(({ key }) => key === 'disclosure-closed')?.screenshotHashes);
    fixture.save();
    await server?.close();
    server = await localVite(fixture.root, folder);
    url = viteAddress(server);
    draws.length = 0;
    expect((await takeSnapshot(options())).scenes.filter((scene) => scene.reusedFrom)).toHaveLength(
      3,
    );
    expect(draws).toEqual([]);
  }, 600_000);

  it('redraws a scene that requests the raw source of a sibling view', async () => {
    const open = pages.openScene;
    vi.spyOn(pages, 'openScene').mockImplementation(async (page, location, locale, ...waits) => {
      const reader = new URL(location).searchParams.get('key') === 'admin-notes';
      if (reader) {
        await page.addInitScript(`import('/src/prototype/DisclosureScene.tsx?raw').then(({ default: source }) => {
          document.body.style.borderBlockStart = '12px solid ' + (source.includes('raw-sibling-change') ? '#ff0000' : '#0000ff');
          document.body.dataset.raw = 'ready';
        });`);
      }
      const late = await open(page, location, locale, ...waits);
      if (reader) await page.waitForFunction(() => document.body.dataset.raw === 'ready');
      return late;
    });
    fixture.save();
    const first = await takeSnapshot(pair());
    expect(first.problems).toEqual([]);
    fixture.save();
    const leaf = join(fixture.root, 'admin/src/prototype/DisclosureScene.tsx');
    await writeFile(leaf, `${await readFile(leaf, 'utf8')}\n// raw-sibling-change\n`);
    fixture.save();
    draws.length = 0;
    const changed = await takeSnapshot(pair());
    expect(draws).toEqual(['admin-notes', 'disclosure-closed']);
    expect(changed.scenes[0]?.screenshotHashes).not.toEqual(first.scenes[0]?.screenshotHashes);
    expect(changed.scenes[0]?.fingerprint).toBeUndefined();
  }, 120_000);

  it('resumes a Vite scene from the terminal journal without drawing it again', async () => {
    const progress = pinSnapshotCheckout(fixture.root).progress();
    error = new Error('Interrupted fixture');
    await expect(takeSnapshot({ ...pair(), progress })).rejects.toThrow('Interrupted fixture');
    expect(draws).toEqual(['admin-notes', 'disclosure-closed']);
    error = undefined;
    draws.length = 0;
    expect((await takeSnapshot({ ...pair(), progress })).problems).toEqual([]);
    expect(draws).toEqual(['disclosure-closed']);
  }, 120_000);

  it('completes a failed Vite report with a selected rerun', async () => {
    error = new SceneRenderError('Transient fixture failure');
    const failed = await takeSnapshot(pair());
    expect(failed.problems.map(({ scene }) => scene)).toContain('disclosure-closed');
    expect(failed.scenes[0]?.fingerprint).toBeDefined();
    error = undefined;
    draws.length = 0;
    const completed = await takeSnapshot({ ...pair(), scene: 'disclosure-closed' });
    expect(draws).toEqual(['disclosure-closed']);
    expect(completed.scene).toBeUndefined();
    expect(completed.problems).toEqual([]);
  }, 120_000);
});
