import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Scenes } from '@buffcore/config';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { takeSnapshot } from './commands/prototype/snapshot.ts';

const world = vi.hoisted(() => ({
  events: [] as string[],
  themeProblems: [] as string[],
  failed: '',
  options: [] as unknown[],
}));

vi.mock('@buffcore/tokens', async (original) => ({
  ...(await original<typeof import('@buffcore/tokens')>()),
  checkTheme: () => {
    if (!world.events.includes('theme')) world.events.push('theme');
    return world.themeProblems;
  },
}));
vi.mock('./commands/prototype/snapshot-runner.ts', async (original) => ({
  ...(await original<typeof import('./commands/prototype/snapshot-runner.ts')>()),
  snapAll: async (
    scenes: readonly { key: string }[],
    _run: unknown,
    _at: unknown,
    options: unknown,
  ) => {
    world.options.push(options);
    world.events.push(`draw ${scenes.map((s) => s.key).join(',')}`);
    return scenes.map(({ key }) => ({
      screenshots: { neutral: `${key}.png` },
      problems:
        key === world.failed
          ? [{ check: 'contrast', scene: key, theme: 'fixture', detail: 'Faint text' }]
          : [],
    }));
  },
}));

const scenes = {
  scenes: ['home', 'settings', 'billing', 'profile'].map((key) => ({
    key,
    title: key,
    surface: 'app',
    frame: 'phone',
    view: 'View',
    props: {},
  })),
  flows: [],
} as unknown as Scenes;
let dir = '';
beforeEach(() => {
  world.events = [];
  world.themeProblems = [];
  world.failed = '';
  world.options = [];
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const take = async (scene?: string, more: { pages?: number } = {}) => {
  dir = await mkdtemp(join(tmpdir(), 'ape-order-'));
  await takeSnapshot({
    scenes,
    locales: ['en'],
    urls: { app: '', admin: '' },
    commit: 'abc1234',
    dir,
    root: dir,
    scene,
    dirty: () => false,
    ...more,
    prepare: async () => void world.events.push('prepare'),
  });
  return JSON.parse(await readFile(join(dir, 'abc1234', 'report.json'), 'utf8'));
};

it('checks the themes first, then starts servers, then draws the scenes in the report order', async () => {
  const saved = await take();
  expect(world.events).toEqual(['theme', 'prepare', 'draw home,settings,billing,profile']);
  expect(saved.scenes.map((s: { key: string }) => s.key)).toEqual([
    'home',
    'settings',
    'billing',
    'profile',
  ]);
  expect(saved.problems).toEqual([]);
});

it('fails on a theme check before any server starts or scene is drawn', async () => {
  world.themeProblems = ['Contrast too low'];
  const saved = await take();
  expect(world.events).toEqual(['theme']);
  // One entry per look the product checks, all of them theme problems.
  expect(saved.problems.length).toBeGreaterThan(0);
  for (const problem of saved.problems)
    expect(problem).toMatchObject({ check: 'theme', detail: 'Contrast too low' });
  expect(saved.scenes).toEqual([]);
});

it('lists every scene in order in a failed full report', async () => {
  world.failed = 'settings';
  const saved = await take();
  expect(saved.scenes.map((s: { key: string }) => s.key)).toEqual([
    'home',
    'settings',
    'billing',
    'profile',
  ]);
  expect(saved.problems).toEqual([
    { check: 'contrast', scene: 'settings', theme: 'fixture', detail: 'Faint text' },
  ]);
  expect(saved.scene).toBeUndefined();
  expect(saved.dirty).toBe(false);
});

it('does not check themes for one scene, and draws only it', async () => {
  const saved = await take('home');
  expect(world.events).toEqual(['prepare', 'draw home']);
  expect(saved.scene).toBe('home');
});

it('hands the page count to the runner', async () => {
  await take(undefined, { pages: 3 });
  expect(world.options).toEqual([{ pages: 3 }]);
});
