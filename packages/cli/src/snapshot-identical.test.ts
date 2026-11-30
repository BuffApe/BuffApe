// Two different scenes whose shots are the same picture are a listed problem; the report's whole
// set of shots is looked at, kept scenes included. The browser is replaced by files the test writes.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Scenes } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { takeSnapshot } from './commands/prototype/snapshot.ts';
import { identicalProblems } from './commands/prototype/snapshot-identical.ts';
import { captureSnapshotCommand } from './commands/ui/snapshot-diagnostics-command.ts';
import { snapshotFailure } from './commands/ui/snapshot-problems.ts';

/** What each scene's shot holds now: the bytes of the picture. */
const pictures: Record<string, string> = {};
vi.mock('./commands/prototype/snapshot-runner.ts', async (original) => ({
  ...(await original<typeof import('./commands/prototype/snapshot-runner.ts')>()),
  snapAll: async (scenes: readonly { key: string }[], run: { out: string; commit: string }) => {
    const done = [];
    for (const { key } of scenes) {
      const file = `${key}.neutral.png`;
      await writeFile(join(run.out, file), pictures[key] ?? key);
      done.push({ screenshots: { neutral: `${run.commit}/${file}` }, cut: [], problems: [] });
    }
    return done;
  },
}));

const keys = ['home', 'settings', 'profile'];
const scenes = {
  scenes: keys.map((key) => ({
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
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
  for (const key of Object.keys(pictures)) delete pictures[key];
  vi.unstubAllEnvs();
});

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
const identical = async () =>
  (
    JSON.parse(await readFile(join(dir, 'abc1234', 'report.json'), 'utf8')).problems as {
      check: string;
      scene?: string;
      theme: string;
      mode?: string;
      detail: string;
    }[]
  ).filter((p) => p.check === 'identical');

describe('the identical check, over one report', () => {
  it('lists two different scenes with the same shot once, naming both, and nothing when they differ', async () => {
    dir = await mkdtemp(join(tmpdir(), 'ape-identical-'));
    pictures.home = 'same';
    pictures.settings = 'same';
    await take();
    const found = await identical();
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ theme: 'neutral', mode: 'light', scene: 'home' });
    expect(found[0]?.detail).toBe(
      'These scenes look exactly alike: home, settings. Make them differ, or remove one.',
    );
    expect(found[0]?.detail).not.toMatch(/[<>]/);
    pictures.settings = 'different';
    await take();
    expect(await identical()).toEqual([]);
  });

  it('lists three scenes with the same shot as one problem', async () => {
    dir = await mkdtemp(join(tmpdir(), 'ape-identical-'));
    for (const key of keys) pictures[key] = 'same';
    await take();
    const found = await identical();
    expect(found).toHaveLength(1);
    expect(found[0]?.detail).toContain('home, settings, profile');
  });

  it('looks at the kept scenes too, and a re-run replaces the old problem for the scenes it re-shot', async () => {
    dir = await mkdtemp(join(tmpdir(), 'ape-identical-'));
    pictures.home = 'a';
    pictures.settings = 'b';
    pictures.profile = 'c';
    await take();
    expect(await identical()).toEqual([]);
    // One scene re-shot to look like a kept one: found, though `home` was not re-shot.
    pictures.settings = 'a';
    await take('settings');
    expect((await identical()).map((p) => p.detail)).toEqual([
      'These scenes look exactly alike: home, settings. Make them differ, or remove one.',
    ]);
    // Another scene re-shot: the old problem stays true, and is not listed twice.
    await take('profile');
    expect(await identical()).toHaveLength(1);
    // The re-shot scene made to differ again: the problem is gone.
    pictures.settings = 'b';
    await take('settings');
    expect(await identical()).toEqual([]);
  });
});

describe('identicalProblems', () => {
  const entry = (key: string, shots: Record<string, string>) => ({
    key,
    title: key,
    surface: 'app' as const,
    frame: 'phone' as const,
    screenshots: shots,
  });

  it('never compares one scene with itself in other themes, or looks at a shot that is gone', async () => {
    dir = await mkdtemp(join(tmpdir(), 'ape-identical-'));
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'a.neutral.png'), 'x');
    await writeFile(join(dir, 'a.neutral.dark.png'), 'x');
    const looks = [themes.neutral];
    const shots = { neutral: 'c/a.neutral.png', 'neutral.dark': 'c/a.neutral.dark.png' };
    // Same bytes in light and dark for one scene: not two scenes.
    expect(await identicalProblems(dir, [entry('a', shots)], looks, 'neutral')).toEqual([]);
    // A second scene whose shot is not on this computer is skipped, not matched.
    const gone = entry('b', { neutral: 'c/b.neutral.png' });
    expect(await identicalProblems(dir, [entry('a', shots), gone], looks, 'neutral')).toEqual([]);
  });

  it('keeps a long list inside the detail’s limit and speaks Spanish when asked', async () => {
    dir = await mkdtemp(join(tmpdir(), 'ape-identical-'));
    const names = Array.from({ length: 40 }, (_, i) => `a-scene-with-a-long-name-${i}`);
    for (const name of names) await writeFile(join(dir, `${name}.png`), 'x');
    const all = names.map((name) => entry(name, { neutral: `c/${name}.png` }));
    const [english] = await identicalProblems(dir, all, [themes.neutral], 'neutral');
    // Some names, the rest counted, and the instruction is still there.
    expect(english?.detail.length).toBeLessThanOrEqual(300);
    expect(english?.detail).toMatch(
      /a-scene-with-a-long-name-0, .*, and \d+ more\. Make them differ, or remove one\.$/,
    );
    expect(english?.detail).not.toMatch(/[<>]/);
    // Few names: all of them, nothing counted.
    const [few] = await identicalProblems(dir, all.slice(0, 3), [themes.neutral], 'neutral');
    expect(few?.detail).not.toContain('more');
    vi.stubEnv('LC_ALL', 'es');
    const [long] = await identicalProblems(dir, all, [themes.neutral], 'neutral');
    expect(long?.detail).toMatch(/, y \d+ más\. Haz que se diferencien, o quita una\.$/);
    const [spanish] = await identicalProblems(dir, all.slice(0, 2), [themes.neutral], 'neutral');
    expect(spanish?.detail).toMatch(
      /^Estas escenas se ven exactamente iguales: a-scene.*quita una\.$/,
    );
    expect(spanish?.detail).not.toMatch(/[<>]/);
  });
});

describe('the identical problem where a person sees problems', () => {
  it('reaches the problems list as its own sentence, not as hidden text', async () => {
    dir = await mkdtemp(join(tmpdir(), 'ape-identical-'));
    pictures.home = 'same';
    pictures.settings = 'same';
    await take();
    const problems = await identical();
    const { findings } = snapshotFailure(process.cwd(), problems);
    expect(findings.map((f) => f.message)).toEqual([
      'These scenes look exactly alike: home, settings. Make them differ, or remove one.',
    ]);
  });
});

describe('the note for a cut shot', () => {
  const result = (cut?: string[]) => ({
    ok: true,
    folder: 'prototype/snapshots/abc1234',
    commit: 'abc1234',
    scene: null,
    remade: false,
    seconds: 1,
    screenshots: 3,
    ...(cut ? { cut } : {}),
    problems: [],
  });
  const capture = (cut?: string[]) =>
    captureSnapshotCommand(
      async () => result(cut),
      () => process.cwd(),
    );

  it('is in the passed result, and absent when no shot was cut', async () => {
    const cut = await capture(['long-list']);
    expect(cut.kind === 'passed' && cut.result).toMatchObject({ ok: true, cut: ['long-list'] });
    const none = await capture();
    expect(none.kind === 'passed' && 'cut' in none.result).toBe(false);
  });
});
