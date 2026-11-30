import { type ChildProcess, spawn } from 'node:child_process';
import { afterEach, expect, it } from 'vitest';
import { stopTree } from './commands/ui/runner.ts';
import {
  clearManualSnapshots,
  endProcess,
  gone,
  hangingSnapshot,
  manualSnapshotFixture,
} from './test/manual-snapshot-fixture.ts';
import { snapshotEnvironment } from './test/snapshot-runner.ts';

afterEach(clearManualSnapshots);
it.each(['timeout', 'output'])(
  'terminates the real child (and on Windows its grandchild) on the %s limit',
  async (limit) => {
    let child: ChildProcess | undefined;
    let grandchild: number | undefined;
    const kills: boolean[] = [];
    const script = hangingSnapshot(
      limit === 'output' ? "setTimeout(() => process.stderr.write('x'.repeat(4096)), 100);" : '',
    );
    const f = await manualSnapshotFixture(
      { timeoutMs: limit === 'timeout' ? 1500 : 5000, maxOutputBytes: 1024 },
      (_spec, cwd) => {
        child = spawn(process.execPath, ['-e', script], {
          cwd,
          env: snapshotEnvironment(),
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        return child;
      },
      (running, group, force) => {
        kills.push(force === true);
        stopTree(running, group, force);
      },
    );
    try {
      await f.start();
      grandchild = await f.grandchild();
      let state = await f.read();
      for (let i = 0; i < 300 && state.status === 'running'; i++) {
        await new Promise((done) => setTimeout(done, 10));
        state = await f.read();
      }
      expect(state.status).toBe('failed');
      expect(state.proof).toBeUndefined();
      expect(state.output).toMatch(/limit/);
      expect(kills).toEqual([true]);
      expect(await gone(child?.pid)).toBe(true);
      // Elsewhere a limit stops the child alone, not its group; Windows stops the whole tree.
      if (process.platform === 'win32') expect(await gone(grandchild)).toBe(true);
    } finally {
      if (child) stopTree(child, false, true);
      endProcess(grandchild);
    }
  },
  15_000,
);
