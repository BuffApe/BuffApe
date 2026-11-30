import { unlink } from 'node:fs/promises';
import { readChanges } from '../change-file.ts';
import { defaultMergeTools, dirty, type MergeResult } from '../change-merge.ts';
import { mainCommit } from '../main-ref.ts';
import { t } from './command-environment.en.ts';
import { deferredSnapshots } from './deferred-checks.ts';
import { postMergeFacts } from './release-fact.ts';
import { recordPrototypeRun, runPrototypeSnapshot } from './server.ts';
import type { DiagnosticRun, StoredRuns } from './snapshot-diagnostics.ts';
import {
  readSnapshotEvidence,
  type SnapshotTarget,
  snapshotFiles,
  snapshotProblem,
  snapshotTarget,
  writeSnapshotEvidence,
} from './snapshot-evidence.ts';
import { SnapshotBusy, takeSnapshotLock } from './snapshot-lock.ts';
import { snapshotFailure } from './snapshot-problems.ts';

type Snapshot = typeof runPrototypeSnapshot;

/** Cached runner results never substitute for commit-bound evidence. */
export async function postMergeRun(
  root: string,
  runs: StoredRuns,
): Promise<DiagnosticRun | undefined> {
  return postMergeFacts(root, runs).run;
}

async function declaredSnapshots(main: string, change?: string): Promise<string[]> {
  if (!change) return [];
  const plan = await readChanges(main);
  const own = plan.changes.find((entry) => entry.id === change);
  if (!own || plan.problems.some((problem) => problem.file.startsWith(`plan/changes/${change}-`)))
    throw new Error(t('checks.snapshot.plan'));
  return deferredSnapshots(own.doneWhen);
}

async function validate(
  root: string,
  target: SnapshotTarget,
  snapshot: Snapshot,
  commands: string[],
  signal?: AbortSignal,
  ordinary = false,
): Promise<DiagnosticRun | undefined> {
  for (const [i, command] of commands.entries()) {
    if (
      i === commands.length - 1 &&
      /^(?:(?:pnpm|npx)\s+(?:(?:exec|run)\s+)?)?ape\s+prototype\s+snapshot(?:\s+--json)?$/.test(
        command,
      )
    ) {
      const id = `post-merge:${target.commit}`;
      recordPrototypeRun(root, id);
      return snapshot(root, signal, id, {
        cwd: target.root,
        commit: target.commit,
        command: command.endsWith('--json') ? command : `${command} --json`,
        json: true,
      });
    }
    const run = await snapshot(root, signal, `snapshot-check:${target.commit}:${i}`, {
      cwd: target.root,
      commit: target.commit,
      command,
    });
    if (run?.state !== 'passed' || signal?.aborted) return run;
  }
  const id = ordinary ? 'snapshot' : `post-merge:${target.commit}`;
  recordPrototypeRun(root, id);
  return snapshot(root, signal, id, {
    cwd: target.root,
    ...(ordinary ? {} : { commit: target.commit }),
  });
}

/** The studio's own earlier snapshot folders are not source, as the merge's clean check reads them. */
async function sourceDirty(root: string): Promise<boolean> {
  const { git } = defaultMergeTools;
  return dirty(root, git, await git(root, ['rev-parse', '--show-prefix']));
}

async function sourceChanged(target: SnapshotTarget, ordinary: boolean): Promise<boolean> {
  if (!ordinary) return sourceDirty(target.root);
  const prefix = await defaultMergeTools.git(target.root, ['rev-parse', '--show-prefix']);
  return Boolean(
    await defaultMergeTools.git(target.root, [
      'status',
      '--porcelain=v1',
      '--untracked-files=all',
      '--',
      ':/',
      `:(top,exclude)${prefix}prototype/snapshots`,
    ]),
  );
}

async function checked(
  root: string,
  target: SnapshotTarget,
  snapshot: Snapshot,
  commands: string[] | undefined,
  signal?: AbortSignal,
  change?: string,
  ordinary = false,
): Promise<MergeResult> {
  let run: DiagnosticRun | undefined;
  let commit = target.commit;
  try {
    await writeSnapshotEvidence(root, {
      commit,
      result: 'failed',
      at: new Date().toISOString(),
      diagnostics: snapshotFailure(root),
    });
    recordPrototypeRun(root, `post-merge:${target.commit}`, {
      state: 'running',
      diagnostics: snapshotFailure(root),
    });
    if (await sourceDirty(target.root)) throw new Error(t('checks.snapshot.clean'));
    run = await validate(
      root,
      target,
      snapshot,
      commands ?? (await declaredSnapshots(target.root, change)),
      signal,
      ordinary,
    );
    if (await sourceChanged(target, ordinary)) throw new Error(t('checks.snapshot.clean'));
  } catch {
    run = { state: 'failed', diagnostics: snapshotFailure(root) };
  }
  try {
    commit = await mainCommit(root, defaultMergeTools.git);
    if (commit !== target.commit)
      run = {
        state: 'failed',
        diagnostics: snapshotFailure(root, [], { sentence: 'ui.snapshot.sourceChanged' }),
      };
  } catch {
    run = { state: 'failed', diagnostics: snapshotFailure(root) };
  }
  return finish(root, commit, run, signal);
}

async function finish(
  root: string,
  commit: string,
  run: DiagnosticRun | undefined,
  signal?: AbortSignal,
): Promise<MergeResult> {
  const passed = run?.state === 'passed' && !signal?.aborted;
  const diagnostics = signal?.aborted
    ? snapshotFailure(root, [], { sentence: 'checks.snapshot.aborted' })
    : (run?.diagnostics ?? snapshotFailure(root, [], { sentence: 'checks.snapshot.noRunner' }));
  try {
    await writeSnapshotEvidence(root, {
      commit,
      result: passed ? 'passed' : 'failed',
      at: new Date().toISOString(),
      ...(!passed ? { diagnostics } : {}),
    });
  } catch {
    const diagnostics = await failedEvidenceWrite(root, commit);
    recordPrototypeRun(root, `post-merge:${commit}`, {
      state: 'failed',
      diagnostics,
    });
    return {
      ok: false,
      reason: 'checks',
      commit,
      diagnostics,
    };
  }
  recordPrototypeRun(root, `post-merge:${commit}`, passed ? run : { state: 'failed', diagnostics });
  return passed ? { ok: true, commit } : { ok: false, reason: 'checks', commit, diagnostics };
}

async function failedEvidenceWrite(root: string, commit: string) {
  await unlink(snapshotFiles(root).evidence).catch(() => {});
  const saved = readSnapshotEvidence(root);
  const open =
    saved.state === 'record' &&
    saved.evidence.commit === commit &&
    saved.evidence.result === 'passed';
  return snapshotFailure(root, [], {
    sentence: open ? 'ui.snapshot.failed.evidence.open' : 'ui.snapshot.failed.evidence',
  });
}

function mergedTarget(
  root: string,
  merged: Extract<MergeResult, { ok: true }>,
): SnapshotTarget | MergeResult {
  let target: SnapshotTarget;
  try {
    target = snapshotTarget(root);
  } catch (error) {
    if (!merged.head) throw error;
    return {
      ...merged,
      detail: undefined,
      ok: false,
      reason: 'checks',
      diagnostics: snapshotFailure(root),
    };
  }
  if (merged.head && target.commit !== merged.commit)
    return {
      ...merged,
      detail: undefined,
      ok: false,
      reason: 'checks',
      diagnostics: snapshotFailure(root, [], { sentence: 'ui.snapshot.sourceChanged' }),
    };
  return target;
}

/** Every Snapshot owns the one repository lock until its final evidence has been written. */
export async function checkAfterMerge(
  root: string,
  merged: MergeResult,
  snapshot: Snapshot = runPrototypeSnapshot,
  signal?: AbortSignal,
  change?: string,
  declarations?: string[],
  ordinary = false,
): Promise<MergeResult> {
  if (!merged.ok) return merged;
  const target = mergedTarget(root, merged);
  if ('ok' in target) return target;
  if (!target.required) return merged;
  let lock: Awaited<ReturnType<typeof takeSnapshotLock>>;
  try {
    lock = await takeSnapshotLock(snapshotFiles(root).lock);
  } catch (error) {
    if (error instanceof SnapshotBusy)
      return {
        ok: false,
        reason: 'busy',
        ...(merged.head ? { head: merged.head, receipt: merged.receipt } : {}),
        ...(change ? { commit: merged.commit } : {}),
        diagnostics: error.diagnostics,
      };
    throw error;
  }
  try {
    const checkedResult = await checked(
      root,
      target,
      snapshot,
      declarations,
      signal,
      change,
      ordinary,
    );
    return checkedResult.ok
      ? { ...merged, ...checkedResult }
      : { ...merged, detail: undefined, ...checkedResult };
  } finally {
    lock.release();
  }
}

/** A full manual Snapshot validates current main; ordinary reports still feed prototype review. */
export async function retryAfterMerge(
  root: string,
  signal?: AbortSignal,
): Promise<boolean | { diagnostics: import('@buffcore/contracts/workbench').SafeDiagnostics }> {
  const target = snapshotTarget(root);
  if (!target.required) return false;
  const result = await checkAfterMerge(
    root,
    { ok: true, commit: target.commit },
    undefined,
    signal,
    undefined,
    [],
    !snapshotProblem(target),
  );
  return !result.ok ? { diagnostics: result.diagnostics ?? snapshotFailure(root) } : true;
}
