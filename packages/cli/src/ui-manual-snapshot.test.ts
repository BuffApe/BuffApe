import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { commandT } from './commands/ui/commands.ts';
import type { Stack } from './commands/ui/stack.ts';
import { linkedFixture } from './test/linked-snapshot-fixture.ts';
import { clearManualSnapshots, manualSnapshotFixture } from './test/manual-snapshot-fixture.ts';
import { assertTransportKeys } from './test/snapshot-boundary-keys.ts';
import { resolvedFindings, resolvedPaths } from './test/snapshot-resolved-paths.ts';

afterEach(clearManualSnapshots);
vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 });
it('SP2 forwards every selected scene through the studio snapshot route', async () => {
  const f = await manualSnapshotFixture();
  const source = (await f.read()).source;
  await f.call('/api/prototype/snapshot', {
    action: 'start',
    change: 'C-001',
    source,
    scenes: ['home', 'design-*'],
  });
  const finished = await f.finish();
  expect(finished.status).toBe('passed');
  expect(finished.recordable).toBe(false);
  expect(finished.proof).toBeUndefined();
  expect(f.started[0]?.spec.args).toEqual([
    'prototype',
    'snapshot',
    '--scene',
    'home',
    '--scene',
    'design-*',
    '--scene-timeout',
    '120',
    '--own-first',
    '--json',
  ]);
});

it('keeps studio Record and Approve closed after a selected run completes an edited failed report', async () => {
  const f = await manualSnapshotFixture();
  f.completeSelection();
  f.failed(true);
  await f.start();
  expect(await f.finish()).toMatchObject({ status: 'failed', recordable: false });

  const folder = `prototype/snapshots/${f.git('rev-parse', '--short', 'HEAD')}`;
  const reportFile = join(f.root, folder, 'report.json');
  const edited = JSON.parse(readFileSync(reportFile, 'utf8'));
  const picture = 'substituted picture';
  const screenshotHashes = { light: createHash('sha256').update(picture).digest('hex') };
  edited.scenes[0].screenshotHashes = screenshotHashes;
  f.put(`${folder}/home.png`, picture);
  f.put(`${folder}/report.json`, JSON.stringify(edited));
  f.failed(false);
  await f.call('/api/prototype/snapshot', {
    action: 'start',
    change: 'C-001',
    source: (await f.read()).source,
    scenes: ['notes-empty'],
  });
  const completed = await f.finish();
  expect(completed).toMatchObject({ status: 'passed', result: { scenes: 2 } });
  expect(JSON.parse(readFileSync(reportFile, 'utf8')).scenes[0]).toMatchObject({
    screenshotHashes,
  });
  f.commit();
  expect.soft(completed.proof).toBeUndefined();
  expect.soft((await f.read()).recordable).toBe(false);
  expect.soft(await f.call('/api/run', { id: 'version:C-001' })).toMatchObject({
    status: 409,
    body: { error: commandT('ui.snapshot.proof') },
  });
  const approve = await f.call('/api/approve', { kind: 'prototype', change: 'C-001', version: 1 });
  expect(approve).toMatchObject({ status: 404, body: { error: expect.stringContaining('C-001') } });
});
it('exposes a private build door and refuses unknown sources before starting a child', async () => {
  const f = await manualSnapshotFixture();
  const source = (await f.read()).source;
  await f.call('/api/prototype/snapshot', {
    action: 'start',
    change: 'C-001',
    source: { ...source, commit: 'b'.repeat(40) },
  });
  expect(f.started).toHaveLength(0);
  f.put('source.ts', 'unsaved');
  await f.start();
  expect(f.started).toHaveLength(0);
});
it('stops one run, ignores late completion and never unlocks recording', async () => {
  const f = await manualSnapshotFixture();
  f.hang();
  await f.start();
  await f.start();
  expect(f.started).toHaveLength(1);
  const stopped = await f.call('/api/prototype/snapshot', { action: 'stop', change: 'C-001' });
  expect(stopped.body.status).toBe('stopped');
  expect(f.killed).toHaveLength(1);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect((await f.read()).proof).toBeUndefined();
  expect((await f.call('/api/run', { id: 'version:C-001' })).status).toBe(409);
});
it('invalidates completed proof when a different change is displayed', async () => {
  const f = await manualSnapshotFixture();
  await f.start();
  expect((await f.finish()).status).toBe('passed');
  const next = await f.read('C-002');
  expect(next.source.change).toBe('C-002');
  expect(next.proof).toBeUndefined();
});

it('FS1R manual responses and progress have closed recursive keys and never contain raw output', async () => {
  const { EventEmitter } = await import('node:events');
  const { PassThrough } = await import('node:stream');
  let finishRun = () => {};
  const f = await manualSnapshotFixture(undefined, () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    });
    setTimeout(() => {
      child.stderr.emit(
        'data',
        Buffer.from('FS1R_RAW_MARKER C:\\private\\tool.js\nSnapshot: 1/2 scenes completed.\n'),
      );
      child.stdout.emit(
        'data',
        Buffer.from(
          JSON.stringify({
            ok: false,
            problems: [
              { path: 'src/view.tsx', line: 12, message: 'FS1R_RAW_MARKER C:\\private\\tool.js' },
            ],
            rawOutput: 'FS1R_RAW_MARKER',
            detail: 'FS1R_RAW_MARKER',
          }),
        ),
      );
    }, 20);
    finishRun = () => child.emit('close', 1);
    return child as unknown as import('node:child_process').ChildProcess;
  });
  const idle = await f.read();
  const started = await f.start();
  await new Promise((done) => setTimeout(done, 50));
  let progress = await f.read();
  await vi.waitFor(async () => {
    progress = await f.read();
    expect(progress.progress).toEqual({ done: 1, total: 2 });
  });
  finishRun();
  const failed = await f.finish();
  for (const [name, body] of [
    ['idle', idle],
    ['started', started.body],
    ['progress', progress],
    ['failed', failed],
  ] as const) {
    expect(JSON.stringify(body)).not.toMatch(/FS1R_RAW_MARKER|C:\\\\private|tool\.js/);
    assertTransportKeys(`manual.${name}`, body);
  }
  expect(progress.progress).toEqual({ done: 1, total: 2 });
});

it('FS1 last path resolution redacts resolved secrets in the snapshot response', async () => {
  const { EventEmitter } = await import('node:events');
  const { PassThrough } = await import('node:stream');
  vi.stubEnv('FS1_RESOLVED_SECRET', 'abc/defghi');
  const f = await manualSnapshotFixture(undefined, () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    });
    setImmediate(() => {
      child.stdout.emit(
        'data',
        Buffer.from(
          JSON.stringify({
            ok: false,
            problems: resolvedPaths.map((path) => ({
              path,
              line: 12,
              message: 'Fix label',
            })),
          }),
        ),
      );
      child.emit('close', 1);
    });
    return child as unknown as import('node:child_process').ChildProcess;
  });
  const execute = f.runner.run.bind(f.runner);
  const run = vi
    .spyOn(f.runner, 'run')
    .mockImplementation((id, spec, onEnd, signal) =>
      execute(
        id,
        { ...spec, environment: { ...spec.environment, FS1_RESOLVED_SECRET: 'abc/defghi' } },
        onEnd,
        signal,
      ),
    );
  try {
    await f.start();
    const reply = await f.finish();
    expect(reply.status).toBe('failed');
    expect(reply.problems).toEqual(resolvedFindings);
    expect(JSON.stringify(reply.diagnostics)).not.toContain('abc/defghi');
  } finally {
    run.mockRestore();
    vi.unstubAllEnvs();
  }
});

it('keeps one session per change: shutdown stops every running snapshot, in its own checkout and on main', async () => {
  vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
  const f = await linkedFixture({ hang: true });
  expect((await f.start()).body.status).toBe('running');
  expect((await f.start('C-002')).body.status).toBe('running');
  expect(f.run.started.map((run) => run.cwd)).toEqual([f.tree, f.root]);
  // Each change shows only its own session.
  expect((await f.read('C-001')).run).toMatchObject({ change: 'C-001', checkout: f.tree });
  expect((await f.read('C-002')).run).toMatchObject({ change: 'C-002', checkout: f.root });
  f.server.close();
  await vi.waitFor(() => expect(f.killed).toHaveLength(2));
  expect(new Set(f.killed)).toEqual(new Set(f.run.children));
});

it('a click probes the servers now: a kept answer never starts a run against a dead app', async () => {
  let seen = { app: true, admin: true, api: true };
  const stack = {
    info: () => ({ answers: seen }),
    refresh: async () => {
      seen = { app: false, admin: true, api: true };
    },
  } as unknown as Stack;
  const f = await manualSnapshotFixture(undefined, undefined, undefined, { stack });
  expect((await f.start()).body.status).toBe('serversNeeded');
  expect(f.started).toHaveLength(0);
});
