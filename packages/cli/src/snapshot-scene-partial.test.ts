import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Scenes } from '@buffcore/config';
import { afterEach, expect, it, vi } from 'vitest';
import { takeSnapshot } from './commands/prototype/snapshot.ts';

// The report-writing function for real; only the browser is replaced.
vi.mock('./commands/prototype/snapshot-runner.ts', async (original) => ({
  ...(await original<typeof import('./commands/prototype/snapshot-runner.ts')>()),
  snapAll: async (scenes: readonly { key: string }[]) =>
    scenes.map(({ key }) => ({ screenshots: { neutral: `${key}.png` }, problems: [] })),
}));

const scenes = {
  scenes: ['home', 'settings'].map((key) => ({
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
afterEach(() => rm(dir, { recursive: true, force: true }));

const take = (scene?: string | string[]) =>
  takeSnapshot({
    scenes,
    locales: ['en'],
    urls: { app: '', admin: '' },
    commit: 'abc1234',
    dir,
    root: dir,
    scene,
    dirty: () => false,
  });
const saved = async () => JSON.parse(await readFile(join(dir, 'abc1234', 'report.json'), 'utf8'));

it('a selected run stays partial unless it repairs an earlier failed full run', async () => {
  dir = await mkdtemp(join(tmpdir(), 'ape-scene-'));
  await take('*');
  expect((await saved()).scene).toBe('*');
  await take(['home', 'settings']);
  expect((await saved()).scene).toEqual(['home', 'settings']);
  // One scene on top of a partial report stays partial, though every scene is now listed.
  await take('home');
  expect((await saved()).scene).toBe('home');
  // A successful full run offers no failed scenes for a selected run to replace.
  await take();
  expect((await saved()).scene).toBeUndefined();
  await take('home');
  const report = await saved();
  expect(report.scene).toBe('home');
  expect(report.partialReason).toContain('no earlier full report with failed scenes');
  expect(report.scenes.map((s: { key: string }) => s.key)).toEqual(['settings', 'home']);
});
