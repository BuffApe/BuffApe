import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Scene } from '@buffcore/config';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import type { Run } from './commands/prototype/scene.ts';

const drawn = vi.hoisted(() => ({
  order: [] as string[],
  warm: undefined as ReadonlySet<string> | undefined,
}));
vi.mock('./commands/prototype/browser.ts', () => ({
  PageLoadError: class extends Error {},
  browserSession: () => ({
    get: async () => ({ version: () => 'fixture' }),
    close: async () => {},
    relaunch: async () => {},
  }),
}));
vi.mock('./commands/prototype/scene.ts', () => ({
  warmSurface: async () => true,
  snapScene: async (_browser: unknown, scene: Scene, run: Run) => {
    const { writeFile } = await import('node:fs/promises');
    drawn.order.push(scene.key);
    drawn.warm ??= run.warmScenes;
    await writeFile(join(run.out, `${scene.key}.png`), `shot ${scene.key}`);
    return {
      screenshots: { light: `${run.commit}/${scene.key}.png` },
      problems:
        scene.key === 'b' ? [{ scene: 'b', check: 'contrast' as const, detail: 'Too faint' }] : [],
    };
  },
}));
vi.mock('./commands/design/reach.ts', () => ({
  viewSources: async () => ({
    app: new Map([
      ['A', new Map([['src/a.tsx', '']])],
      ['B', new Map([['src/b.tsx', '']])],
    ]),
  }),
}));

const { ownFirst, ownSceneKeys } = await import('./commands/prototype/own-scenes.ts');
const { takeSnapshot } = await import('./commands/prototype/snapshot.ts');

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});
beforeEach(() => {
  drawn.order = [];
  drawn.warm = undefined;
});
const folder = () => {
  const root = mkdtempSync(join(tmpdir(), 'own-scenes-'));
  roots.push(root);
  return root;
};

const scene = (key: string, view = 'A') =>
  ({ key, title: key, surface: 'app', frame: 'phone', view, props: {} }) as unknown as Scene;

const keys = ['a', 'b', 'c', 'd'];
async function snapshot(own?: ReadonlySet<string>) {
  const dir = join(folder(), 'prototype/snapshots');
  const report = await takeSnapshot({
    scenes: { scenes: keys.map((key) => scene(key)), flows: [] },
    locales: ['en'],
    urls: { app: '', admin: '' },
    commit: 'abc1234',
    dir,
    pages: 1,
    ownScenes: own,
  });
  const { createdAt, ...rest } = report;
  return { rest, order: [...drawn.order], warm: drawn.warm };
}

it('draws the change’s own scenes first, the others in their order, and keeps the report as it was', async () => {
  const plain = await snapshot();
  expect(plain.order).toEqual(['a', 'b', 'c', 'd']);
  drawn.order = [];
  drawn.warm = undefined;
  const own = await snapshot(new Set(['c', 'd']));
  expect(own.order).toEqual(['c', 'd', 'a', 'b']);
  // The scene that warms the surface is the first one drawn on it.
  expect([...(own.warm ?? [])]).toEqual(['c']);
  // Every result stayed with its own scene, and the report is the one an unordered run writes.
  expect(own.rest).toEqual(plain.rest);
  expect(own.rest.scenes.map((s) => s.key)).toEqual(keys);
  expect(own.rest.scenes.map((s) => s.screenshots.light)).toEqual(
    keys.map((key) => `abc1234/${key}.png`),
  );
  expect(own.rest.problems).toEqual([{ scene: 'b', check: 'contrast', detail: 'Too faint' }]);
});

it.each([undefined, new Set<string>()])(
  'keeps the old order when no scene is named (%s)',
  async (own) => {
    expect((await snapshot(own)).order).toEqual(keys);
  },
);

it('puts the own scenes first and leaves each group in the order it had', () => {
  const list = keys.map((key) => ({ key }));
  expect(ownFirst(list, new Set(['d', 'b'])).map((s) => s.key)).toEqual(['b', 'd', 'a', 'c']);
  expect(ownFirst(list, undefined)).toBe(list);
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe', windowsHide: true }).trim();
function repo(trunk = 'main', sub = '') {
  const top = folder();
  const root = sub ? join(top, sub) : top;
  git(top, 'init', '-q', '-b', trunk);
  for (const [key, value] of [
    ['user.name', 'Fixture'],
    ['user.email', 'fixture@example.test'],
    ['commit.gpgsign', 'false'],
    ['core.hooksPath', '.no-hooks'],
  ] as const)
    git(top, 'config', key, value);
  for (const file of ['a', 'b']) {
    mkdirSync(join(root, 'src'), { recursive: true });
    writeFileSync(join(root, `src/${file}.tsx`), `export const ${file} = 1;\n`);
  }
  git(top, 'add', '.');
  git(top, 'commit', '-qm', 'base');
  return { top, root };
}
const view = (key: string, name: string) => scene(key, name);
const all = [view('s1', 'A'), view('s2', 'B'), view('s3', 'A')];

it('names the scenes whose view files changed on the branch since main', async () => {
  const { top, root } = repo();
  git(top, 'checkout', '-qb', 'change');
  writeFileSync(join(root, 'src/a.tsx'), 'export const a = 2;\n');
  git(top, 'commit', '-qam', 'edit a');
  expect([...((await ownSceneKeys(root, all)) ?? [])]).toEqual(['s1', 's3']);
});

it('reads the changed files from the product’s own folder inside a larger repository', async () => {
  const { top, root } = repo('main', 'sample/notes');
  git(top, 'checkout', '-qb', 'change');
  writeFileSync(join(root, 'src/b.tsx'), 'export const b = 2;\n');
  git(top, 'commit', '-qam', 'edit b');
  expect([...((await ownSceneKeys(root, all)) ?? [])]).toEqual(['s2']);
});

it('names none on main itself, and nothing is first', async () => {
  const { root } = repo();
  expect((await ownSceneKeys(root, all))?.size).toBe(0);
});

it('cannot tell on a detached head, with no main, or outside Git, so the old order stays', async () => {
  const detached = repo();
  git(detached.top, 'checkout', '-q', '--detach');
  expect(await ownSceneKeys(detached.root, all)).toBeUndefined();
  const other = repo('trunk');
  expect(await ownSceneKeys(other.root, all)).toBeUndefined();
  expect(await ownSceneKeys(folder(), all)).toBeUndefined();
  expect(readFileSync(join(detached.root, 'src/a.tsx'), 'utf8')).toContain('a');
});
