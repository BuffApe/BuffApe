import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { Scene } from '@buffcore/config';
import { afterEach, expect, it, vi } from 'vitest';
import type { Run } from './commands/prototype/scene.ts';
import { takeSnapshot } from './commands/prototype/snapshot.ts';
import { SNAPSHOT_TIMEOUT_MS } from './commands/ui/prototype-snapshot.ts';
import { clearManualSnapshots, manualSnapshotFixture } from './test/manual-snapshot-fixture.ts';
import { snapshotRunView as runView } from './test/snapshot-diagnostics.ts';

const browser = vi.hoisted(() => ({
  scene:
    vi.fn<
      (scene: Scene, run: Run) => Promise<{ screenshots: Record<string, string>; problems: [] }>
    >(),
}));
vi.mock('./commands/prototype/browser.ts', () => ({
  PageLoadError: class extends Error {},
  // The marks' picture route imports it; no test here takes a picture.
  launchBrowser: async () => {
    throw new Error('no browser in this test');
  },
  browserSession: () => ({
    get: async () => ({ version: () => 'fixture' }),
    close: async () => {},
    relaunch: async () => {},
  }),
}));
vi.mock('./commands/prototype/scene.ts', () => ({
  warmSurface: async () => true,
  snapScene: (_browser: unknown, scene: Scene, run: Run) => browser.scene(scene, run),
}));

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await clearManualSnapshots();
});
vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 });

const scenes = ['first', 'second'].map((key) => ({
  key,
  title: key,
  surface: 'app' as const,
  frame: 'phone' as const,
  view: 'Fixture',
  props: {},
}));
const deferred = () => {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};

/** Real HTTP route, Runner, snapshot writer and files; only the browser/child transport is fake. */
async function fixture(artifacts = { 'data.json': { records: [] } } as Record<string, unknown>) {
  const gate = deferred();
  let running!: Promise<void>;
  let child!: ChildProcess;
  let calls = 0;
  let signal: NodeJS.Signals | undefined;
  let first!: () => void;
  const entered = new Promise<void>((resolve) => {
    first = resolve;
  });
  browser.scene.mockImplementation(async (scene, run) => {
    const name = `${scene.key}.png`;
    await writeFile(join(run.out, name), `new ${scene.key}`);
    if (scene.key === 'second') {
      first();
      await gate.promise;
    }
    return { screenshots: { light: `${run.commit}/${name}` }, problems: [] };
  });
  const f = await manualSnapshotFixture(
    undefined,
    (spec, cwd) => {
      calls++;
      child = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(),
        stderr: new PassThrough(),
        exitCode: null,
        pid: undefined,
      }) as unknown as ChildProcess;
      running = (async () => {
        const commit = f.git('rev-parse', '--short', 'HEAD');
        const folder = `prototype/snapshots/${commit}`;
        try {
          await takeSnapshot({
            scenes: { scenes, flows: [] },
            locales: ['en'],
            urls: { app: '', admin: '' },
            commit,
            dir: join(cwd, 'prototype/snapshots'),
            runId: spec.snapshotRunId,
            artifacts,
          });
          child.stdout?.emit(
            'data',
            Buffer.from(
              JSON.stringify({
                ok: true,
                folder,
                remade: false,
                scene: null,
                problems: [],
              }),
            ),
          );
          child.emit('close', 0);
        } catch (error) {
          child.stderr?.emit('data', Buffer.from(String(error)));
          child.emit('close', signal ? null : 7, signal);
        }
      })();
      return child;
    },
    () => {
      gate.reject(new Error('browser terminated'));
    },
  );
  const commit = f.git('rev-parse', '--short', 'HEAD');
  const dir = join(f.root, 'prototype/snapshots');
  const old = {
    'report.json': JSON.stringify({
      commit,
      createdAt: '2026-11-01T00:00:00.000Z',
      themes: ['base'],
      locales: ['en'],
      scenes: scenes.map((scene) => ({ ...scene, screenshots: { light: `${commit}/old.png` } })),
      problems: [],
    }),
    'data.json': JSON.stringify({ records: [{ name: 'old' }] }),
    'old.png': 'old photo',
    'obsolete.json': 'old data',
  };
  for (const [name, text] of Object.entries(old))
    f.put(`prototype/snapshots/${commit}/${name}`, text);
  const files = () => readdir(join(dir, commit));
  const unchanged = async () => {
    expect((await files()).sort()).toEqual(Object.keys(old).sort());
    for (const [name, text] of Object.entries(old))
      expect(await readFile(join(dir, commit, name), 'utf8')).toBe(text);
  };
  return {
    ...f,
    dir,
    commit,
    entered,
    unchanged,
    files,
    calls: () => calls,
    release: async () => {
      gate.resolve();
      await running;
    },
    fail: async (by?: NodeJS.Signals) => {
      signal = by;
      gate.reject(new Error('second: browser crashed'));
      await running;
    },
  };
}

/** The one finding a failed run with nothing else to list carries: its cause and its kept log. */
const kept = (code: number) => ({
  path: '.ape/logs/snapshot-failed-snapshot.log',
  line: 1,
  message: `Snapshot stopped with exit code ${code} before any problems could be listed. Its whole output is in this file.`,
});

it('a failed studio run preserves an earlier complete snapshot byte for byte and removes only its partial files', async () => {
  const f = await fixture();
  await f.start();
  await f.entered;
  await f.fail();
  const result = await f.finish();
  expect(result).toMatchObject({
    status: 'failed',
    problems: [kept(7)],
    output: 'Snapshot failed; fix the listed problems and take it again.',
  });
  await f.unchanged();
  expect(await readdir(f.dir)).toEqual([f.commit]);
  expect(runView(f.runner.all().snapshot)).toMatchObject({
    state: 'failed',
    output: 'Snapshot failed; fix the listed problems and take it again.',
  });
});

it('a finished studio run replaces all earlier files, with final screenshot paths and no private files tracked', async () => {
  const f = await fixture();
  await f.start();
  await f.entered;
  await f.unchanged();
  expect(f.git('status', '--porcelain', '--untracked-files=all')).not.toMatch(/run-/);
  await f.release();
  expect((await f.finish()).status).toBe('passed');
  expect((await f.files()).sort()).toEqual(['data.json', 'first.png', 'report.json', 'second.png']);
  const report = JSON.parse(await readFile(join(f.dir, f.commit, 'report.json'), 'utf8'));
  expect(report.scenes[0].screenshots.light).toBe(`${f.commit}/first.png`);
  expect(await readdir(f.dir)).toEqual([f.commit]);
});

it('a failure writing the last artifact cannot publish a half-finished replacement', async () => {
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  const f = await fixture({ 'data.json': circular });
  await f.start();
  await f.entered;
  await f.release();
  expect(await f.finish()).toMatchObject({
    status: 'failed',
    problems: [kept(7)],
    output: 'Snapshot failed; fix the listed problems and take it again.',
  });
  await f.unchanged();
  expect(await readdir(f.dir)).toEqual([f.commit]);
});

it('a read for another selection never stops the active child; a second start is refused without deleting anything', async () => {
  const f = await fixture();
  await f.start();
  await f.entered;
  await f.read('C-002');
  expect(f.killed).toEqual([]);
  expect((await f.read()).status).toBe('running');
  const second = await f.start('C-002');
  expect(second).toMatchObject({ status: 409, body: { error: 'snapshot is running already.' } });
  expect(f.calls()).toBe(1);
  await f.unchanged();
  await f.release();
  expect((await f.finish()).status).toBe('passed');
});

it('a studio run past the former 15 minute bound finishes using the real route and files', async () => {
  const f = await fixture();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  await f.start();
  await f.entered;
  await vi.advanceTimersByTimeAsync(16 * 60 * 1000);
  expect(f.killed).toEqual([]);
  await f.release();
  vi.useRealTimers();
  expect((await f.finish()).status).toBe('passed');
  expect(await f.files()).toContain('report.json');
});

it('the named timeout publishes a failure reason to the page and the studio log and preserves old files', async () => {
  expect(SNAPSHOT_TIMEOUT_MS).toBe(30 * 60 * 1000);
  const f = await fixture();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  await f.start();
  await f.entered;
  await vi.advanceTimersByTimeAsync(SNAPSHOT_TIMEOUT_MS);
  vi.useRealTimers();
  const result = await f.finish();
  expect(result).toMatchObject({ status: 'failed', output: expect.stringMatching(/time limit/i) });
  // The kill names its limit and the kept log, and the log is there.
  expect(result.problems).toEqual([
    {
      path: '.ape/logs/snapshot-failed-snapshot.log',
      line: 1,
      message: 'Snapshot stopped at its 30-minute time limit. What it printed is in this file.',
    },
  ]);
  expect(await readFile(join(f.root, '.ape/logs/snapshot-failed-snapshot.log'), 'utf8')).toContain(
    'time limit',
  );
  expect(runView(f.runner.all().snapshot)).toMatchObject({
    state: 'failed',
    output: expect.stringMatching(/time limit/i),
  });
  await f.unchanged();
  expect(await readdir(f.dir)).toEqual([f.commit]);
});

it('a signalled child reports one plain failure sentence without its raw signal output', async () => {
  const f = await fixture();
  await f.start();
  await f.entered;
  await f.fail('SIGTERM');
  expect(await f.finish()).toMatchObject({
    status: 'failed',
    problems: [
      {
        path: '.ape/logs/snapshot-failed-snapshot.log',
        line: 1,
        message:
          'Snapshot was stopped by the signal SIGTERM before any problems could be listed. Its whole output is in this file.',
      },
    ],
    output: 'Snapshot failed; fix the listed problems and take it again.',
  });
  expect(runView(f.runner.all().snapshot)?.output).toBe(
    'Snapshot failed; fix the listed problems and take it again.',
  );
});

it('one scene replaces its results and keeps the other scene and files', async () => {
  const f = await fixture();
  await f.start();
  await f.entered;
  await f.release();
  await f.finish();
  f.put(`prototype/snapshots/${f.commit}/keep.txt`, 'keep me');
  const second = await readFile(join(f.dir, f.commit, 'second.png'));
  const report = await takeSnapshot({
    scenes: { scenes, flows: [] },
    scene: 'first',
    locales: ['en'],
    urls: { app: '', admin: '' },
    dir: f.dir,
    commit: f.commit,
  });
  expect(report.scenes.map((s) => s.key).sort()).toEqual(['first', 'second']);
  expect(await readFile(join(f.dir, f.commit, 'second.png'))).toEqual(second);
  expect(await readFile(join(f.dir, f.commit, 'keep.txt'), 'utf8')).toBe('keep me');
});
