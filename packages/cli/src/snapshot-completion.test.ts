import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineScenes, type Scene } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readModel } from './commands/prototype/data.ts';
import type { SnapshotReport } from './commands/prototype/report.ts';
import type { Run } from './commands/prototype/scene.ts';
import { SceneRenderError } from './commands/prototype/scene-render.ts';
import { takeSnapshot } from './commands/prototype/snapshot.ts';
import { snapshot } from './commands/prototype/snapshot-command.ts';
import { recordVersion } from './commands/prototype/versions.ts';
import { clearProducts, commit, git, product, put } from './test/change-environment-fixture.ts';

// Each test runs several snapshots; at this machine's load one can pass 5 s.
vi.setConfig({ testTimeout: 15_000 });

const world = vi.hoisted(() => ({
  root: '',
  browser: '140',
  drawn: [] as string[],
  failed: new Set<string>(),
  duringDraw: () => {},
}));

vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => world.root,
  loadEnv: () => ({ APE_ENV: 'development', APE_APP_URL: 'http://127.0.0.1:1' }),
  loadProduct: async () => ({ locales: ['en'] }),
}));
vi.mock('./commands/prototype/browser.ts', async (original) => ({
  ...(await original<typeof import('./commands/prototype/browser.ts')>()),
  browserSession: () => ({
    get: async () => ({ version: () => world.browser }),
    close: async () => {},
  }),
}));
vi.mock('./commands/prototype/scene.ts', () => ({
  warmSurface: async () => {},
  snapScene: async (_browser: unknown, { key }: Scene, run: Run) => {
    world.drawn.push(key);
    world.duringDraw();
    if (world.failed.has(key)) throw new SceneRenderError('The view did not mount');
    const screenshots = Object.fromEntries(
      ['fixture', 'fixture.dark'].map((look) => {
        const file = `${key}.${look}.png`;
        writeFileSync(join(run.out, file), `${key} in ${look}`);
        return [look, `${run.commit}/${file}`];
      }),
    );
    return {
      screenshots,
      cut: [],
      problems: [],
      hints: [],
      apiCalls: false,
      untrackedRequests: false,
    };
  },
}));

const keys = ['first-failure', 'healthy', 'last-failure'];
const scenesOf = (keys: string[]) =>
  defineScenes({
    theme: { ...themes.neutral, key: 'fixture' },
    scenes: keys.map((key) => ({ key, title: key, surface: 'app', view: 'View', props: {} })),
  });
let head = '';
let folder = '';
const reportPath = () => join(world.root, folder, 'report.json');
const report = (): SnapshotReport => JSON.parse(readFileSync(reportPath(), 'utf8'));
const saveReport = (value: SnapshotReport) => writeFileSync(reportPath(), JSON.stringify(value));

function identifyCommit() {
  head = git(world.root, 'rev-parse', 'HEAD');
  folder = `prototype/snapshots/${git(world.root, 'rev-parse', '--short', 'HEAD')}`;
}

beforeEach(() => {
  ({ root: world.root } = product());
  const root = world.root;
  world.browser = '140';
  world.drawn = [];
  world.failed = new Set(['first-failure', 'last-failure']);
  world.duringDraw = () => {};
  put(root, '.gitignore', '.ape/\n.env\nprototype/snapshots/**/*.png\n');
  put(root, 'app/package.json', '{}');
  put(root, 'app/src/prototype/views.ts', 'export const View = () => 1;');
  put(root, 'prototype/scenes.ts', `export default ${JSON.stringify(scenesOf(keys))};`);
  put(
    root,
    'plan/changes/C-001-first.md',
    [
      '---',
      'id: C-001',
      'title: First',
      'milestone: M1',
      'type: feature',
      'touches: {}',
      'doneWhen: [pnpm test]',
      '---',
      'First change.',
    ].join('\n'),
  );
  commit(root);
  identifyCommit();
  vi.stubGlobal('fetch', async () => ({ status: 200 }));
  vi.stubEnv('LC_ALL', 'en');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  clearProducts();
});

async function run(scene?: string[]) {
  let out = '';
  const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    out += String(chunk);
    return true;
  });
  const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await snapshot({ json: true, pages: 1, ...(scene ? { scene } : {}) });
    return { code: process.exitCode, json: JSON.parse(out) };
  } finally {
    stdout.mockRestore();
    stderr.mockRestore();
    process.exitCode = undefined;
  }
}

const failed = ['first-failure', 'last-failure'];
const record = () => recordVersion(world.root, 'C-001', 'Review fixture', new Date(), false);

it('completes the same report from multiple selections and Record accepts it', async () => {
  expect(await run()).toMatchObject({ code: 1, json: { ok: false, scene: null } });
  const first = report();
  expect(first.scenes.map((scene) => scene.key)).toEqual(keys);
  expect(first.problems.map((problem) => problem.scene)).toEqual(failed);
  expect(first.inputsFingerprint).toMatch(/^[a-f0-9]{64}$/);
  world.failed.clear();
  world.drawn = [];
  expect(await run(failed)).toMatchObject({ code: 0, json: { ok: true, scene: null } });
  expect(world.drawn).toEqual(failed);
  const completed = report();
  expect(completed).toMatchObject({ problems: [], inputsFingerprint: first.inputsFingerprint });
  expect(completed.scene).toBeUndefined();
  expect(completed.scenes.map((scene) => scene.key)).toEqual(keys);
  expect(completed.scenes[1]).toEqual({
    ...first.scenes[1],
    fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect(completed.scenes[1]?.fingerprint).not.toBe(first.scenes[1]?.fingerprint);
  commit(world.root);
  expect((await record()).versions[0]).toMatchObject({ commit: head });
}, 60_000);

it.each([
  [
    'another commit',
    'no earlier full report',
    () => {
      put(world.root, 'app/src/prototype/views.ts', 'export const View = () => 2;');
      commit(world.root);
      identifyCommit();
    },
  ],
  [
    'mismatched report commit',
    'different commit',
    () => saveReport({ ...report(), commit: 'aaaaaaa' }),
  ],
  [
    'changed inputs',
    'inputs changed',
    () => {
      world.browser = '141';
    },
  ],
  ['changed dirty state', 'differ on unsaved work', () => put(world.root, 'unsaved.txt', 'dirty')],
  ['different design', 'design changed', () => saveReport({ ...report(), design: 'different' })],
  [
    'a missing unrelated scene',
    'missing other scenes',
    () => {
      const old = report();
      saveReport({ ...old, scenes: old.scenes.filter((scene) => scene.key !== 'healthy') });
    },
  ],
  [
    'a missing retained screenshot',
    'screenshots could not be verified',
    () => {
      rmSync(join(world.root, folder, 'healthy.fixture.png'));
    },
  ],
  [
    'a retained screenshot with changed bytes',
    'screenshots could not be verified',
    () => writeFileSync(join(world.root, folder, 'healthy.fixture.png'), 'Changed picture'),
  ],
  [
    'a reuse claim in the editable report without a committed ancestor',
    'screenshots could not be verified',
    () => {
      const old = report();
      const healthy = old.scenes.find((scene) => scene.key === 'healthy');
      if (!healthy) throw new Error('Missing retained scene');
      healthy.reusedFrom = 'aaaaaaa';
      old.reuseReport = 'a'.repeat(40);
      saveReport(old);
    },
  ],
] as const)('keeps the rerun partial with %s', async (_case, reason, change) => {
  expect((await run()).code).toBe(1);
  change();
  world.failed.clear();
  expect(await run(failed)).toMatchObject({
    code: 0,
    json: { scene: failed, partialReason: expect.stringContaining(reason) },
  });
  expect(report().scene).toEqual(failed);
  commit(world.root);
  await expect(record()).rejects.toThrow('A partial snapshot cannot record a version');
});

it('keeps a rerun partial if a scene was added to the catalog at the same commit', async () => {
  expect((await run()).code).toBe(1);
  const first = report();
  world.failed.clear();
  const rerun = await takeSnapshot({
    scenes: scenesOf([...keys, 'new-scene']),
    scene: failed,
    locales: ['en'],
    urls: { app: '', admin: '' },
    root: world.root,
    dir: join(world.root, 'prototype', 'snapshots'),
    commit: first.commit,
    dirty: () => false,
    artifacts: { 'data.json': await readModel(world.root) },
  });
  // The input fingerprint lists every scene, so an added one is refused there.
  expect(rerun).toMatchObject({
    scene: failed,
    problems: [],
    partialReason: expect.stringContaining('inputs changed'),
  });
  commit(world.root);
  await expect(record()).rejects.toThrow('A partial snapshot cannot record a version');
});

it.each([false, true])(
  'keeps selected scene fingerprints without an earlier fingerprint (legacy report: %s)',
  async (legacy) => {
    if (legacy) {
      expect((await run()).code).toBe(1);
      const first = report();
      delete first.inputsFingerprint;
      saveReport(first);
    }
    world.failed.clear();
    expect((await run(failed)).code).toBe(0);
    const selected = report();
    expect(selected.scene).toEqual(failed);
    for (const key of failed)
      expect(selected.scenes.find((scene) => scene.key === key)?.fingerprint).toMatch(
        /^[a-f0-9]{64}$/,
      );
  },
);

it.each([false, true])(
  'checks for input edits during a selected run (legacy report: %s)',
  async (legacy) => {
    let previous: SnapshotReport | undefined;
    if (legacy) {
      expect((await run()).code).toBe(1);
      previous = report();
      delete previous.inputsFingerprint;
      saveReport(previous);
    }
    world.failed.clear();
    world.duringDraw = () =>
      put(world.root, 'app/src/prototype/views.ts', 'export const View = () => 2;');
    expect(await run(failed)).toMatchObject({
      code: 2,
      json: { diagnostics: { sentence: 'prototype.checkoutChanged' } },
    });
    if (previous) expect(report()).toEqual(previous);
  },
);

it('keeps a failed rerun full when it covered all failures and Record refuses it', async () => {
  expect((await run()).code).toBe(1);
  world.failed.delete('first-failure');
  expect(await run(failed)).toMatchObject({ code: 1, json: { scene: null } });
  expect(report().problems.map((problem) => problem.scene)).toEqual(['last-failure']);
  commit(world.root);
  await expect(record()).rejects.toThrow('A failed or unreadable snapshot report');
});

it('Record refuses a passing report that leaves out a committed scene', async () => {
  world.failed.clear();
  expect((await run()).code).toBe(0);
  const full = report();
  saveReport({ ...full, scenes: full.scenes.slice(0, 2) });
  commit(world.root);
  await expect(record()).rejects.toThrow('did not finish');
});
