import { setTimeout as delay } from 'node:timers/promises';
import type { Scene } from '@buffcore/config';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Run } from './commands/prototype/scene.ts';
import { snapAll } from './commands/prototype/snapshot-runner.ts';

const world = vi.hoisted(() => ({
  cores: 8,
  free: 64 * 1024 ** 3,
  started: [] as string[],
  open: 0,
  most: 0,
  problem: new Set<string>(),
  thrown: '',
}));

vi.mock('node:os', async (original) => ({
  ...(await original<typeof import('node:os')>()),
  availableParallelism: () => world.cores,
  freemem: () => world.free,
}));
vi.mock('./commands/prototype/scene.ts', () => ({
  warmSurface: async () => {},
  snapScene: async (_browser: unknown, { key }: Scene) => {
    world.started.push(key);
    world.open++;
    world.most = Math.max(world.most, world.open);
    try {
      await delay(5);
      if (world.thrown === key) throw new Error('Fixture stopped');
      return {
        screenshots: { fixture: `${key}.png` },
        cut: [],
        problems: world.problem.has(key)
          ? [{ check: 'contrast' as const, scene: key, theme: 'fixture', detail: 'Faint text' }]
          : [],
        hints: [],
      };
    } finally {
      world.open--;
    }
  },
}));

const scene = (key: string) =>
  ({ key, title: key, surface: 'app', frame: 'phone', view: 'View', props: {} }) as Scene;
const keys = (n: number) => Array.from({ length: n }, (_, i) => `s${i}`);
const run = (relaunch = vi.fn(async () => {})) =>
  ({
    commit: 'abc1234',
    out: '',
    urls: { app: '', admin: '' },
    session: { get: async () => ({}), close: async () => {}, relaunch },
  }) as unknown as Run;

beforeEach(() => {
  Object.assign(world, {
    cores: 8,
    free: 64 * 1024 ** 3,
    started: [],
    open: 0,
    most: 0,
    thrown: '',
  });
  world.problem.clear();
  vi.stubEnv('LC_ALL', 'en');
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it.each([1, 2, 3, 4])(
  'opens %s pages at once when asked for them, whatever the memory',
  async (pages) => {
    world.free = 0;
    await snapAll(keys(8).map(scene), run(), 40, { pages });
    expect(world.most).toBe(pages);
  },
);

it('opens half the cores of pages, up to four, with enough memory', async () => {
  await snapAll(keys(8).map(scene), run());
  expect(world.most).toBe(4);
});

it.each([
  [undefined, 2],
  [4, 4],
] as const)(
  'draws a mixed app and admin snapshot at the expected pace with --pages=%s',
  async (pages, expected) => {
    await snapAll([{ ...scene('admin'), surface: 'admin' }, ...keys(7).map(scene)], run(), 40, {
      pages,
    });
    expect(world.most).toBe(expected);
  },
);

it('opens one page when the free memory is low, and when the cores are few', async () => {
  world.free = 1024 ** 3;
  await snapAll(keys(8).map(scene), run());
  expect(world.most).toBe(1);
  world.free = 64 * 1024 ** 3;
  world.cores = 2;
  world.most = 0;
  await snapAll(keys(8).map(scene), run());
  expect(world.most).toBe(1);
});

it('keeps the finding and draws every scene across browser batches', async () => {
  world.problem.add('s1');
  const relaunch = vi.fn(async () => {});
  const done = await snapAll(keys(6).map(scene), run(relaunch), 2, { pages: 2 });
  expect(done).toHaveLength(6);
  expect(done[1]?.problems).toMatchObject([{ scene: 's1', check: 'contrast' }]);
  expect(relaunch).toHaveBeenCalledTimes(2);
  expect(world.started).toEqual(keys(6));
});

it('still aborts the whole run when a scene throws', async () => {
  world.thrown = 's1';
  await expect(snapAll(keys(6).map(scene), run(), 40, { pages: 2 })).rejects.toThrow(
    'Fixture stopped',
  );
  expect(world.started.length).toBeLessThan(6);
});
