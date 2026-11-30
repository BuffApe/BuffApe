import { Command } from 'commander';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as merges from './commands/change-merge.ts';
import { addChangeMergeCommand } from './commands/change-merge-command.ts';
import { slotLock, takeRunLocks } from './commands/prototype/snapshot-slots.ts';
import {
  captureSnapshotCommand,
  printCommandFailure,
} from './commands/ui/snapshot-diagnostics-command.ts';
import { takeSnapshotLock } from './commands/ui/snapshot-lock.ts';
import { snapshotFailure } from './commands/ui/snapshot-problems.ts';
import * as project from './project.ts';
import { worktreeFixture } from './test/snapshot-worktree-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  process.exitCode = 0;
});
it.each([false, true])('CLI merge presents a captured lock refusal (JSON: %s)', async (json) => {
  vi.stubEnv('LC_ALL', 'en');
  vi.spyOn(project, 'findRoot').mockReturnValue('/fixture');
  vi.spyOn(merges, 'mergeOne').mockResolvedValue({
    ok: false,
    reason: 'busy',
    diagnostics: snapshotFailure('', [], { sentence: 'ui.snapshot.lock.failed' }),
  });
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const command = new Command();
  addChangeMergeCommand(command);
  await command.parseAsync(['node', 'ape', 'merge', 'C-001', ...(json ? ['--json'] : [])]);
  const text = log.mock.calls[0]?.[0];
  expect(json ? JSON.parse(String(text)).detail : text).toBe(
    'The action could not finish; check its lock and try again.',
  );
  expect(process.exitCode).toBe(1);
});

describe.each([false, true])('CLI snapshot refusal in a linked worktree (JSON: %s)', (json) => {
  it('presents no free slot as one sentence and exits 2', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const fixture = worktreeFixture({ 'buffcore.config.ts': 'export default {};\n' });
    const held = [];
    try {
      for (const slot of [1, 2]) held.push(await takeSnapshotLock(slotLock(fixture.linked, slot)));
      const captured = await captureSnapshotCommand(
        async () => {
          await takeRunLocks(fixture.linked);
          return {} as never;
        },
        () => fixture.linked,
      );
      if (captured.kind === 'passed') throw new Error('The refusal did not happen');
      const out: string[] = [];
      const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
        out.push(String(chunk));
        return true;
      });
      try {
        printCommandFailure(captured, json, (text) => out.push(text));
      } finally {
        write.mockRestore();
      }
      // One finding, at the scenes file, with the sentence as its message; nothing else is said.
      const sentence =
        'Two snapshots are already running in this repository. Take this one when one has finished.';
      if (json) {
        const reply = JSON.parse(out.join(''));
        expect(reply.problems).toEqual([
          { path: 'prototype/scenes.ts', line: 1, message: sentence },
        ]);
      } else expect(out.join('')).toBe(`prototype/scenes.ts:1  ${sentence}`);
      expect(process.exitCode).toBe(2);
    } finally {
      for (const lock of held) lock.release();
      fixture.remove();
    }
  });
});
