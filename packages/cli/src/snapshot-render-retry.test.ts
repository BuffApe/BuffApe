import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineScenes, type Scene } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PageLoadError } from './commands/prototype/browser.ts';
import type { SnapshotReport } from './commands/prototype/report.ts';
import type { Run } from './commands/prototype/scene.ts';
import { SceneRenderError, SceneTimeoutError } from './commands/prototype/scene-render.ts';
import { snapshot } from './commands/prototype/snapshot-command.ts';
import { snapAll } from './commands/prototype/snapshot-runner.ts';
import { clearProducts, commit, git, product, put } from './test/change-environment-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const world = vi.hoisted(() => ({
  root: '',
  /** What each scene's next tries throw; a try past the list draws. */
  errors: new Map<string, Error[]>(),
  warmError: undefined as Error | undefined,
  warmed: 0,
  finding: '',
  tries: [] as { key: string; limit: number | undefined }[],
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
    get: async () => ({ version: () => '140' }),
    close: async () => {},
    relaunch: async () => {},
  }),
}));
vi.mock('./commands/prototype/scene.ts', () => ({
  warmSurface: async () => {
    world.warmed++;
    if (world.warmError) throw world.warmError;
  },
  snapScene: async (_browser: unknown, { key }: Scene, run: Run) => {
    world.tries.push({ key, limit: run.sceneTimeout });
    const error = world.errors.get(key)?.shift();
    if (error) throw error;
    const screenshots = Object.fromEntries(
      ['fixture', 'fixture.dark'].map((look) => {
        const file = `${key}.${look}.png`;
        writeFileSync(join(run.out, file), `${key} in ${look}`);
        return [look, `${run.commit}/${file}`];
      }),
    );
    const problems =
      world.finding === key
        ? [{ check: 'contrast' as const, scene: key, theme: 'fixture', detail: 'Faint text' }]
        : [];
    return { screenshots, cut: [], problems, hints: [], apiCalls: false, untrackedRequests: false };
  },
}));

const keys = ['flaky', 'after'];
let folder = '';
const report = (): SnapshotReport =>
  JSON.parse(readFileSync(join(world.root, folder, 'report.json'), 'utf8'));
const identifyCommit = () => {
  folder = `prototype/snapshots/${git(world.root, 'rev-parse', '--short', 'HEAD')}`;
};
const thrown = (text: string) => new SceneRenderError(`Scene "flaky" failed: ${text}`);
const tries = (key: string) => world.tries.filter((made) => made.key === key).length;

beforeEach(() => {
  ({ root: world.root } = product());
  const root = world.root;
  world.errors = new Map();
  world.warmError = undefined;
  world.warmed = 0;
  world.finding = '';
  world.tries = [];
  const scenes = defineScenes({
    theme: { ...themes.neutral, key: 'fixture' },
    scenes: keys.map((key) => ({ key, title: key, surface: 'app', view: 'View', props: {} })),
  });
  put(root, '.gitignore', '.ape/\n.env\nprototype/snapshots/**/*.png\n');
  put(root, 'app/package.json', '{}');
  put(root, 'app/src/prototype/views.ts', 'export const View = () => 1;');
  put(root, 'prototype/scenes.ts', `export default ${JSON.stringify(scenes)};`);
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

async function run(json = true) {
  const out: string[] = [];
  const keep = (value: unknown) => {
    out.push(String(value));
    return true;
  };
  const spies = [
    vi.spyOn(process.stdout, 'write').mockImplementation(keep),
    vi.spyOn(console, 'log').mockImplementation(keep),
    vi.spyOn(console, 'error').mockImplementation(keep),
  ];
  try {
    await snapshot({ json, pages: 1 });
    const text = out.join('\n');
    return {
      code: Number(process.exitCode ?? 0),
      text,
      json: json ? JSON.parse(out.find((line) => line.startsWith('{')) as string) : undefined,
    };
  } finally {
    for (const spy of spies) spy.mockRestore();
    process.exitCode = undefined;
  }
}

it('passes a scene that failed to render once, and marks and names it with the first line', async () => {
  world.errors.set('flaky', [thrown('The view did not mount')]);
  const result = await run();
  expect(result.code).toBe(0);
  expect(tries('flaky')).toBe(2);
  expect(result.json.retried).toEqual(['flaky']);
  const [scene, after] = report().scenes;
  expect(scene).toMatchObject({
    key: 'flaky',
    retried: true,
    retryError: 'Scene "flaky" failed: The view did not mount',
  });
  expect(result.json.renderRetried).toEqual([{ scene: 'flaky', error: scene?.retryError }]);
  expect(after).not.toHaveProperty('retried');
  expect(after).not.toHaveProperty('retryError');
});

it('names a render retry in the terminal, apart from a timeout retry', async () => {
  world.errors.set('flaky', [thrown('The view did not mount')]);
  world.errors.set('after', [new SceneTimeoutError('Scene timed out')]);
  const result = await run(false);
  expect(result.code).toBe(0);
  const line = report().scenes[0]?.retryError;
  expect(result.text).toContain(`Retried once after a render error: flaky. First error: ${line}`);
  expect(result.text).toContain('Retried once at twice the render limit: after.');
});

it('does not carry the marks into a scene reused by a later commit', async () => {
  world.errors.set('flaky', [thrown('The view did not mount')]);
  expect((await run()).code).toBe(0);
  commit(world.root);
  put(world.root, 'notes.md', 'Unrelated');
  commit(world.root);
  identifyCommit();
  world.tries = [];
  const result = await run();
  expect(world.tries).toEqual([]);
  expect(report().scenes[0]).toMatchObject({ key: 'flaky', reusedFrom: expect.any(String) });
  expect(report().scenes[0]).not.toHaveProperty('retried');
  expect(report().scenes[0]).not.toHaveProperty('retryError');
  expect(result.json.renderRetried).toBeUndefined();
});

it('fails a scene after two render errors, with the second one, and draws the next', async () => {
  world.errors.set('flaky', [thrown('First'), thrown('Second'), thrown('Third')]);
  const result = await run();
  expect(result.code).toBe(1);
  expect(tries('flaky')).toBe(2);
  expect(tries('after')).toBe(1);
  expect(result.json.retried).toEqual(['flaky']);
  expect(result.json.renderRetried).toHaveLength(1);
  expect(report().problems).toMatchObject([
    { check: 'render', scene: 'flaky', detail: 'Scene "flaky" failed: Second' },
  ]);
  expect(report().scenes[0]).toMatchObject({
    retried: true,
    retryError: 'Scene "flaky" failed: First',
  });
});

it('tries a scene with a check finding once', async () => {
  world.finding = 'flaky';
  const result = await run();
  expect(result.code).toBe(1);
  expect(tries('flaky')).toBe(1);
  expect(result.json.retried).toBeUndefined();
  expect(report().scenes[0]).not.toHaveProperty('retried');
});

const scene = { key: 'flaky', title: 'flaky', surface: 'app', frame: 'phone' } as Scene;
const draw = () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  return snapAll([scene, { ...scene, key: 'after' }], {
    commit: 'abc1234',
    out: world.root,
    urls: { app: '', admin: '' },
    sceneTimeout: 1000,
  } as unknown as Run);
};
const timedOut = () => new SceneTimeoutError('Scene timed out');
const unloaded = () => new PageLoadError('The page did not load');
const rendered = () => thrown('The view did not mount');

it.each([
  ['a timeout, then a render error', timedOut, rendered, [1000, 2000], false],
  ['a render error, then a timeout', rendered, timedOut, [1000, 1000], true],
  ['a render error, then a page that does not load', rendered, unloaded, [1000, 1000], true],
  ['a page that does not load, then a render error', unloaded, rendered, [1000, 1000], false],
] as const)('gives no third try after %s', async (_case, first, second, limits, afterError) => {
  world.errors.set('flaky', [first(), second(), rendered()]);
  const [failed, next] = await draw();
  expect(world.tries.filter(({ key }) => key === 'flaky').map(({ limit }) => limit)).toEqual(
    limits,
  );
  expect(failed?.problems).toMatchObject([{ check: 'render', scene: 'flaky' }]);
  expect(!!failed?.retryError).toBe(afterError);
  expect(next?.problems).toEqual([]);
});

it('leaves a warm-up render error as it was: the scene fails without being drawn', async () => {
  world.warmError = rendered();
  const [failed] = await draw();
  expect(world.warmed).toBe(1);
  expect(tries('flaky')).toBe(0);
  expect(failed?.problems).toMatchObject([{ check: 'render', scene: 'flaky' }]);
  expect(failed).not.toHaveProperty('retried');
});
