import { type ChildProcess, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, expect, it, vi } from 'vitest';
import { snapshotRunFolder } from './commands/prototype/snapshot-storage.ts';
import { stopTree } from './commands/ui/runner.ts';
import {
  clearManualSnapshots,
  gone,
  manualSnapshotFixture,
} from './test/manual-snapshot-fixture.ts';
import { snapshotRunView as runView } from './test/snapshot-diagnostics.ts';
import { snapshotEnvironment } from './test/snapshot-runner.ts';

vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 });

afterEach(async () => {
  vi.restoreAllMocks();
  await clearManualSnapshots();
});

it('keeps the output cap enforced and kills once while waiting for the child to close', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const f = await manualSnapshotFixture(
    { timeoutMs: 5000, maxOutputBytes: 100 },
    () => {
      const child = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(),
        stderr: new PassThrough(),
        exitCode: null,
        pid: undefined,
      }) as unknown as ChildProcess;
      setImmediate(() => {
        for (let i = 0; i < 3; i++) child.stderr?.emit('data', Buffer.alloc(200, 'x'));
      });
      return child;
    },
    (child) => {
      setImmediate(() => child.emit('close', 1));
    },
  );
  await f.start();
  expect(await f.finish()).toMatchObject({
    status: 'failed',
    output: expect.stringContaining('output limit'),
  });
  expect(f.killed).toHaveLength(1);
  expect(log).toHaveBeenCalledOnce();
});

it('a kill at the overall limit names the limit and keeps what the child printed', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const f = await manualSnapshotFixture(
    { timeoutMs: 300, maxOutputBytes: 4096 },
    () => {
      const child = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(),
        stderr: new PassThrough(),
        exitCode: null,
        pid: undefined,
      }) as unknown as ChildProcess;
      setImmediate(() => child.stderr?.emit('data', Buffer.from('Rendering scene 19')));
      return child;
    },
    (child) => {
      setImmediate(() => child.emit('close', 1));
    },
  );
  await f.start();
  const reply = await f.finish();
  expect(reply.problems).toEqual([
    {
      path: '.ape/logs/snapshot-failed-snapshot.log',
      line: 1,
      message: 'Snapshot stopped at its 0.005-minute time limit. What it printed is in this file.',
    },
  ]);
  expect(reply.output).toBe('Snapshot reached its time limit; take it again.');
  expect(readFileSync(join(f.root, '.ape/logs/snapshot-failed-snapshot.log'), 'utf8')).toContain(
    'Rendering scene 19',
  );
});

it('a launch exception reports one plain sentence instead of exposing the raw exception', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const f = await manualSnapshotFixture(undefined, () => {
    throw new Error('fixture: snapshot child could not start');
  });
  await f.start();
  expect(await f.finish()).toMatchObject({
    status: 'failed',
    problems: [],
    output: 'Snapshot failed before any problems could be listed; take it again.',
  });
  expect(runView(f.runner.all().snapshot)).toMatchObject({
    state: 'failed',
    output: 'Snapshot failed before any problems could be listed; take it again.',
  });
  expect(log).toHaveBeenCalledOnce();
});

it.each(['partial', 'promotion', 'moved-head'])(
  'a timed-out real child loses only its own %s folder; the old snapshot is preserved or restored',
  async (phase) => {
    let child: ChildProcess | undefined;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const f = await manualSnapshotFixture(
      { timeoutMs: 1500, maxOutputBytes: 4096 },
      (spec, cwd) => {
        if (phase === 'moved-head') {
          f.put('source.ts', 'export const value = 2;');
          f.commit();
        }
        const commit = f.git('rev-parse', '--short', 'HEAD');
        const dir = join(cwd, 'prototype/snapshots');
        const privateDir = snapshotRunFolder(dir, commit, spec.snapshotRunId ?? 'missing-id');
        const script = `
          const { mkdirSync, writeFileSync, renameSync } = require('node:fs');
          const { join } = require('node:path');
          const privateDir = ${JSON.stringify(privateDir)};
          mkdirSync(join(privateDir, 'snapshot'), { recursive: true });
          writeFileSync(join(privateDir, '.gitignore'), '*\\n');
          writeFileSync(join(privateDir, 'snapshot', 'partial.png'), 'unfinished');
          ${phase === 'promotion' ? `renameSync(${JSON.stringify(join(dir, commit))}, join(privateDir, 'previous'));` : ''}
          console.error('Rendering second scene');
          setInterval(() => {}, 1000);
        `;
        child = spawn(process.execPath, ['-e', script], {
          cwd,
          env: snapshotEnvironment(),
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        return child;
      },
      stopTree,
    );
    const commit = f.git('rev-parse', '--short', 'HEAD');
    const dir = join(f.root, 'prototype/snapshots');
    const previousReport = JSON.stringify({
      commit,
      createdAt: '2026-11-14T00:00:00.000Z',
      scenes: [],
      problems: [],
    });
    f.put(`prototype/snapshots/${commit}/report.json`, previousReport);
    f.put(`prototype/snapshots/${commit}/old.png`, 'earlier screenshot');
    f.put(`prototype/snapshots/${commit}.run-another/.gitignore`, '*\n');
    f.put(`prototype/snapshots/${commit}.run-another/partial.png`, 'another live run');
    try {
      await f.start();
      await vi.waitFor(
        async () => {
          expect(
            (await readdir(dir)).some(
              (name) => name.includes('.run-') && name !== `${commit}.run-another`,
            ),
          ).toBe(true);
          expect(f.runner.all().snapshot).not.toHaveProperty('output');
        },
        { timeout: 1200 },
      );
      let result = await f.read();
      await vi.waitFor(
        async () => {
          result = await f.read();
          expect(result.status).toBe('failed');
        },
        { timeout: 5000 },
      );
      expect(result.output).toMatch(/time limit/);
      expect(result.output).not.toContain('Rendering second scene');
      expect(result.problems).toEqual([
        {
          path: '.ape/logs/snapshot-failed-snapshot.log',
          line: 1,
          message:
            'Snapshot stopped at its 0.025-minute time limit. What it printed is in this file.',
        },
      ]);
      expect(
        readFileSync(join(f.root, '.ape/logs/snapshot-failed-snapshot.log'), 'utf8'),
      ).toContain('Rendering second scene');
      expect(runView(f.runner.all().snapshot)?.output).toMatch(/time limit/);
      expect(log).toHaveBeenCalledOnce();
      expect(log.mock.calls[0]?.[0]).toMatch(/time limit/);
      expect(await gone(child?.pid)).toBe(true);
      expect(await readFile(join(dir, commit, 'report.json'), 'utf8')).toBe(previousReport);
      expect(await readFile(join(dir, commit, 'old.png'), 'utf8')).toBe('earlier screenshot');
      expect((await readdir(dir)).sort()).toEqual([commit, `${commit}.run-another`].sort());
      expect(await readFile(join(dir, `${commit}.run-another/partial.png`), 'utf8')).toBe(
        'another live run',
      );
    } finally {
      if (child) stopTree(child, false, true);
    }
  },
  20_000,
);
