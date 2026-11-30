import { unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import * as checkout from './commands/ui/prototype-checkout.ts';
import * as review from './commands/ui/prototype-review.ts';
import { clearManualSnapshots, manualSnapshotFixture } from './test/manual-snapshot-fixture.ts';

const deadline = 60_000;
let f: Awaited<ReturnType<typeof manualSnapshotFixture>>;
let reportFile: string;

beforeAll(async () => {
  f = await manualSnapshotFixture();
  f.hang();
  const commit = f.git('rev-parse', 'HEAD');
  reportFile = join(
    f.root,
    'prototype/snapshots',
    f.git('rev-parse', '--short', 'HEAD'),
    'report.json',
  );
  // Progress uses the same source for every run. The stub child replaces only the report files.
  const source = (_root: string, change: string) => ({
    change,
    checkout: f.root,
    commit,
    dirty: false,
  });
  const resolve = (root: string, change: string) => ({
    source: source(root, change),
    place: undefined,
  });
  vi.spyOn(review, 'prototypeSource').mockImplementation(source);
  vi.spyOn(checkout, 'snapshotCheckout').mockImplementation(resolve);
  vi.spyOn(checkout, 'readSnapshotCheckout').mockImplementation(async (root, change) =>
    resolve(root, change),
  );
}, deadline);

afterEach(async () => {
  if (f?.runner.all().snapshot?.state === 'running') {
    await f.call('/api/prototype/snapshot', { action: 'stop', change: 'C-001' });
    await f.finish();
  }
}, deadline);

afterAll(async () => {
  vi.restoreAllMocks();
  await clearManualSnapshots();
}, deadline);

async function start() {
  const snapshot = await f.start();
  expect(snapshot, 'Snapshot start').toMatchObject({ status: 200, body: { status: 'running' } });
  // The stub child writes its report in setImmediate.
  await new Promise<void>((resolve) => setImmediate(resolve));
  return snapshot.body;
}

it.each(['problem', 'problema'])(
  'counts streamed %s lines, then publishes the report result on completion',
  async (word) => {
    expect((await start()).progress).toEqual({ done: 0 });
    f.progress('Snapshot of 151 sce');
    f.progress('nes:\n');
    for (let i = 0; i < 37; i++) {
      f.progress(`  Snapshotting scene "scene-${i}"…\n`);
      f.progress(`  Scene ${i}: 0 ${word}(s)`);
      f.progress('\n');
    }
    const running = await f.read();
    expect(running.progress).toEqual({ done: 37, total: 151 });
    expect(running.result).toBeUndefined();
    f.scenes(151);
    f.end();
    const ended = await f.finish();
    expect(ended.status).toBe('passed');
    expect(ended.result).toEqual({ scenes: 151 });
    expect(ended.recordable).toBe(false);
  },
  deadline,
);

it(
  'clears the previous result when another run starts with an old report still on disk',
  async () => {
    await start();
    f.end();
    expect((await f.finish()).result).toEqual({ scenes: 1 });
    await start();
    f.progress('Snapshot of 151 scenes:\n  Home: 0 problem(s)\n');
    const running = await f.read();
    expect(running.status).toBe('running');
    expect(running.progress).toEqual({ done: 1, total: 151 });
    expect(running.result).toBeUndefined();
    expect(running.proof).toBeUndefined();
    f.end();
    await f.finish();
  },
  deadline,
);

it.each(['stop', 'exit', 'missing'] as const)(
  'never publishes a passing result after %s',
  async (ending) => {
    await start();
    f.progress('Snapshot of 1 scenes:\n  Home: 0 problem(s)\n');
    expect((await f.read()).progress).toEqual({ done: 1, total: 1 });
    if (ending === 'stop')
      await f.call('/api/prototype/snapshot', { action: 'stop', change: 'C-001' });
    else {
      if (ending === 'missing') unlinkSync(reportFile);
      f.end(ending === 'exit' ? 1 : 0);
    }
    const ended = await f.finish();
    expect(ended.status).toBe(ending === 'stop' ? 'stopped' : 'failed');
    expect(ended.result).toBeUndefined();
    expect(ended.proof).toBeUndefined();
  },
  deadline,
);

it(
  'FS1R progress and running state never publish the snapshot diagnostic tail',
  async () => {
    await start();
    const raw = 'private path=C:\\machine\\tool.js abc\u001b[31mdef\u200bghi';
    f.progress(`Snapshot of 1 scenes:\n  ${raw}: 0 problem(s)\n`);
    const running = await f.read();
    expect(running.progress).toEqual({ done: 1, total: 1 });
    const state = await (
      await fetch(`http://127.0.0.1:${f.port}/api/state`, { headers: { 'x-ape-token': 'fixture' } })
    ).json();
    expect(state.runs.snapshot).toEqual({ state: 'running' });
    expect(f.runner.all().snapshot).not.toHaveProperty('output');
    const diagnostic = {
      status: running.status,
      progress: running.progress,
      output: running.output,
      problems: running.problems,
    };
    for (const value of ['private', 'C:', 'machine', 'abc', 'def', 'ghi']) {
      expect(JSON.stringify(diagnostic)).not.toContain(value);
      expect(JSON.stringify(state.runs)).not.toContain(value);
    }
    f.end();
    await f.finish();
  },
  deadline,
);
