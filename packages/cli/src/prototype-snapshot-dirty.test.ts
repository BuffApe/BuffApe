import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type SnapshotHint, unsavedWork } from './commands/prototype/report.ts';
import { takeSnapshot } from './commands/prototype/snapshot.ts';
import { HOST_GIT_MAX_BUFFER } from './commands/safe-git.ts';

const drawing = { during: () => {} };
let hints: SnapshotHint[] = [];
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
  snapScene: async (_b: unknown, scene: { key: string }) => {
    drawing.during();
    return {
      screenshots: { light: `fixture/${scene.key}.png` },
      problems: [],
      hints: hints.filter((hint) => hint.scene === scene.key),
    };
  },
}));

const roots: string[] = [];
afterEach(() => {
  drawing.during = () => {};
  hints = [];
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const scenes = ['first', 'second'].map((key) => ({
  key,
  title: key,
  surface: 'app' as const,
  frame: 'phone' as const,
  view: 'Fixture',
  props: {},
}));

function repository(product = '') {
  const repo = mkdtempSync(join(tmpdir(), 'ape-dirty-'));
  roots.push(repo);
  const root = join(repo, product);
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe' }).trim();
  const put = (path: string, text: string, from = root) => {
    mkdirSync(join(from, path, '..'), { recursive: true });
    writeFileSync(join(from, path), text);
  };
  git('init', '-q');
  git('config', 'user.email', 'person@example.test');
  git('config', 'user.name', 'Person');
  put('screens/Home.tsx', 'export const Home = 1;\n');
  git('add', '.');
  git('commit', '-qm', 'fixture');
  return { repo, root, git, put };
}

const snap = (root: string, dirty: (() => boolean) | undefined, scene?: string | string[]) =>
  takeSnapshot({
    scenes: { scenes, flows: [] },
    locales: ['en'],
    urls: { app: '', admin: '' },
    commit: 'abc1234',
    dir: join(root, 'prototype', 'snapshots'),
    dirty,
    ...(scene ? { scene } : {}),
  });
const saved = () => false;
const unsaved = () => true;
const dirtyOf = async (root: string) =>
  JSON.parse(await readFile(join(root, 'prototype/snapshots/abc1234/report.json'), 'utf8')).dirty;

const hint = (scene: string, detail = 'Font hint'): SnapshotHint => ({
  scene,
  detail,
  theme: 'neutral',
  mode: 'light',
  locale: 'en',
});

describe('snapshot hints on disk', () => {
  it('replaces hints for reshot scenes and keeps the others', async () => {
    const f = repository();
    hints = [hint('first'), hint('second')];
    expect((await snap(f.root, saved)).hints).toEqual(hints);
    hints = [];
    const refreshed = await snap(f.root, saved, 'first');
    expect(refreshed.hints).toEqual([hint('second')]);
    expect(refreshed.problems).toEqual([]);
  });

  it('keeps the report within the approval reader’s Git buffer when hints are numerous', async () => {
    const f = repository();
    hints = Array.from({ length: 20_000 }, () => hint('first', 'x'.repeat(190)));
    const report = await snap(f.root, saved);
    const bytes = await readFile(join(f.root, 'prototype/snapshots/abc1234/report.json'));
    expect(bytes.length).toBeLessThan(HOST_GIT_MAX_BUFFER);
    expect(report.hints?.length).toBeGreaterThan(0);
    expect(report.hints?.length).toBeLessThan(hints.length);
    expect(report.problems).toEqual([]);
  });
});

describe('unsavedWork', () => {
  it('is false for a clean tree and for untracked files in the snapshot folders', () => {
    const f = repository();
    expect(unsavedWork(f.root)).toBe(false);
    f.put('prototype/snapshots/abc1234/report.json', '{}\n');
    f.put('prototype/snapshots/abc1234/data.json', '{}\n');
    f.put('prototype/snapshots/abc1234.run-0d9c1f4e-1111-4222-8333-944445555666.42/x.json', '{}');
    expect(unsavedWork(f.root)).toBe(false);
  });

  it('is true for an edit, and for a new file outside the snapshot folders', () => {
    const f = repository();
    f.put('screens/Home.tsx', 'export const Home = 2;\n');
    expect(unsavedWork(f.root)).toBe(true);
    f.git('checkout', '--', 'screens/Home.tsx');
    expect(unsavedWork(f.root)).toBe(false);
    f.put('screens/New.tsx', 'export const New = 1;\n');
    expect(unsavedWork(f.root)).toBe(true);
  });

  it('is true for an edit to a committed snapshot file: only new snapshot output is set aside', () => {
    const f = repository();
    f.put('prototype/snapshots/abc1234/report.json', '{}\n');
    f.git('add', '.');
    f.git('commit', '-qm', 'snapshot');
    expect(unsavedWork(f.root)).toBe(false);
    f.put('prototype/snapshots/abc1234/report.json', '{"again":1}\n');
    expect(unsavedWork(f.root)).toBe(true);
  });

  it('never counts the selector misses file, committed or not (S3c)', () => {
    const f = repository();
    f.put('prototype/snapshots/selector-misses.json', '{"misses":[]}\n');
    expect(unsavedWork(f.root)).toBe(false);
    f.git('add', '.');
    f.git('commit', '-qm', 'misses');
    f.put('prototype/snapshots/selector-misses.json', '{"misses":[1]}\n');
    expect(unsavedWork(f.root)).toBe(false);
    f.git('add', '.');
    expect(unsavedWork(f.root)).toBe(false);
  });

  it('sees the whole repository for a product in a subfolder, and only its own snapshot folder', () => {
    const f = repository('apps/product');
    f.put('prototype/snapshots/abc1234/report.json', '{}\n');
    expect(unsavedWork(f.root)).toBe(false);
    f.put('packages/ui/Button.tsx', 'export const color = "red";\n', f.repo);
    expect(unsavedWork(f.root)).toBe(true);
    rmSync(join(f.repo, 'packages'), { recursive: true });
    f.put('apps/other/prototype/snapshots/abc1234/report.json', '{}\n', f.repo);
    expect(unsavedWork(f.root)).toBe(true);
  });
});

describe('the snapshot report says whether the work was saved', () => {
  it('writes dirty: true over unsaved work and dirty: false over saved work', async () => {
    const f = repository();
    expect((await snap(f.root, unsaved)).dirty).toBe(true);
    expect(await dirtyOf(f.root)).toBe(true);
    expect((await snap(f.root, saved)).dirty).toBe(false);
    expect(await dirtyOf(f.root)).toBe(false);
  });

  it('says dirty when the caller did not say', async () => {
    const f = repository();
    expect((await snap(f.root, undefined)).dirty).toBe(true);
  });

  it('asks once the scenes are drawn, so an edit made while they were drawn counts', async () => {
    const f = repository();
    drawing.during = () => f.put('screens/Home.tsx', 'export const Home = 3;\n');
    expect((await snap(f.root, () => unsavedWork(f.root))).dirty).toBe(true);
  });

  it('keeps a scene drawn over unsaved work dirty, until every scene is drawn again', async () => {
    const f = repository();
    await snap(f.root, unsaved, 'first');
    expect((await snap(f.root, saved, 'second')).dirty).toBe(true);
    expect((await snap(f.root, saved, ['first', 'second'])).dirty).toBe(false);
    const clean = repository();
    await snap(clean.root, saved, 'first');
    expect((await snap(clean.root, saved, 'second')).dirty).toBe(false);
  });
});
