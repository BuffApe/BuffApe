// The prototype snapshot runners the studio's servers register, one per product folder.
import { existsSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CommandRun } from '@buffcore/admin-shell/workbench';
import { snapshotsDir } from '../prototype/report.ts';
import { cleanSnapshotChild } from '../prototype/snapshot-storage.ts';
import { type CommandSpec, commandFor } from './commands.ts';
import type { Runner } from './runner.ts';
import { captureRecordedRun, type DiagnosticRun } from './snapshot-diagnostics.ts';

export const snapshotRunners = new Map<string, Runner>();
export const runnerKey = (root: string) =>
  existsSync(root) ? realpathSync.native(root) : resolve(root);
type DiagnosticId =
  | 'snapshot'
  | 'post-merge'
  | `snapshot:${string}`
  | `post-merge:${string}`
  | `snapshot-check:${string}`
  | `compare:${string}`;
export function recordPrototypeRun<T extends string>(
  root: string,
  id: T,
  run?: T extends DiagnosticId ? DiagnosticRun : CommandRun | DiagnosticRun,
): void {
  snapshotRunners.get(runnerKey(root))?.record(id, run);
}

/** Autopilot starts its own fresh run on the same runner as the person's Snapshot command. */
export function runPrototypeSnapshot(
  root: string,
  signal?: AbortSignal,
  id = 'snapshot',
  options?: {
    cwd: string;
    scenes?: readonly string[];
    commit?: string;
    command?: string;
    json?: boolean;
    limits?: CommandSpec['limits'];
    snapshotRunId?: string;
    /** Keep only the problems the result lists, not the progress lines the tool printed. */
    listedOnly?: boolean;
    onSnapshotProgress?: CommandSpec['onSnapshotProgress'];
  },
): Promise<DiagnosticRun | undefined> {
  const runner = snapshotRunners.get(runnerKey(root));
  const spec = options?.command
    ? { program: 'shell' as const, args: [options.command], json: options.json ?? false }
    : commandFor('snapshot', { seeds: [], changes: [], scenes: options?.scenes });
  if (!runner || !spec) return Promise.resolve(undefined);
  const child = options
    ? {
        ...spec,
        cwd: options.cwd,
        validationCommit: options.commit,
        limits: options.limits,
        onSnapshotProgress: options.onSnapshotProgress,
        ...(options.snapshotRunId ? { snapshotRunId: options.snapshotRunId } : {}),
      }
    : spec;
  return new Promise((resolve) => {
    const finish = async () => {
      const run = runner.all()[id];
      if (options?.snapshotRunId) {
        // Leftover folders are tidied here, not judged: a child that published its whole snapshot
        // passed, and a folder that cannot be removed now is removed by the next recovery.
        await cleanSnapshotChild(snapshotsDir(options.cwd), options.snapshotRunId).catch(() => {});
      }
      resolve(run ? captureRecordedRun(options?.cwd ?? root, run) : undefined);
    };
    const started = runner.run(id, child, finish, signal);
    if (!started) resolve(undefined);
  });
}
