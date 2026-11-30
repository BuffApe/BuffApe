import type { ChildProcess } from 'node:child_process';
import type { CommandRun } from '@buffcore/admin-shell/workbench';
import type { SafeDiagnostics } from '@buffcore/contracts/workbench';
import type { Check } from '../change.ts';
import type { MergeTools } from '../change-merge.ts';
import { checkFailure, type MergeFailure } from '../change-merge-failure.ts';
import type { KeepOutput } from '../change-merge-log.ts';
import { commandEnvironment } from './command-environment.ts';
import { watchCommand } from './command-output.ts';
import { type CommandSpec, jsonOf, resultOf } from './commands.ts';
import type { Start } from './runner.ts';
import { checkDiagnostics, checkName } from './snapshot-check-diagnostics.ts';
import { type Comparison, captureComparison, comparisonSchema } from './snapshot-compare.ts';
import { loggedFailure } from './snapshot-log.ts';
import { failedSnapshotResult, snapshotFailure } from './snapshot-problems.ts';
import {
  configuredSnapshotRedact,
  type SnapshotRedact,
  snapshotRedactor,
  snapshotTextRedactor,
} from './snapshot-redaction.ts';

/** A captured run cannot hold a diagnostic string; raw-output fields are compile errors. */
export interface DiagnosticRun {
  state: CommandRun['state'];
  diagnostics: SafeDiagnostics;
  durationMs?: number;
  summary?: CommandRun['summary'];
  files?: readonly string[];
  comparison?: Comparison;
  output?: never;
  problems?: never;
  problemCount?: never;
}
type CheckMeasurement = Omit<Check, 'output'> & { output?: never };
export type StoredRuns = Readonly<Record<string, CommandRun | DiagnosticRun>>;

/** Environment/launch failures are reduced to a sentence before their first caller sees them. */
export function launchSnapshot(
  start: Start,
  spec: CommandSpec,
  root: string,
  complete: (run: DiagnosticRun) => void,
  kill: (child: ChildProcess) => void,
  end?: () => void,
  signal?: AbortSignal,
  kind?: 'change' | 'compare',
  /** The runner's id: a failed run's log is named for it. */
  id?: string,
) {
  try {
    const cwd = spec.cwd ?? root;
    const scope = commandEnvironment(
      cwd,
      spec.environment ?? process.env,
      !!spec.validationCommit || spec.args[1] === 'snapshot',
    );
    const child = start({ ...spec, environment: scope.environment }, cwd);
    captureSnapshot(child, spec, cwd, complete, kill, end, signal, scope.hidden, kind, id);
  } catch {
    complete({
      state: 'failed',
      diagnostics: snapshotFailure(root, [], {
        compare: kind === 'compare' || spec.args[1] === 'compare',
        sentence: spec.args[0] === 'change' ? 'ui.checks.failed' : undefined,
      }),
    });
    end?.();
  }
}

function captured(
  root: string,
  spec: CommandSpec,
  code: number,
  raw: string,
  tail: string,
  hidden: readonly string[],
  reason?: 'timeout' | 'output',
  kind?: 'change' | 'compare',
  stopped = false,
  signal?: string,
  id?: string,
): DiagnosticRun {
  if (kind === 'change' || spec.args[0] === 'change')
    return mergeCheckResult(root, code, raw, hidden).run;
  const redact = snapshotRedactor(hidden);
  const comparison = kind === 'compare' || spec.args[1] === 'compare';
  const parsed = jsonOf(raw);
  const result = spec.json
    ? resultOf(
        comparison ? 'compare' : 'snapshot',
        code,
        raw,
        spec.program === 'ape' && spec.args.includes('--scene'),
      )
    : undefined;
  const state = result?.state ?? (code === 0 ? 'passed' : 'failed');
  let diagnostics = failedSnapshotResult(root, spec.json ? raw : tail, comparison, redact, reason);
  if (!comparison && spec.args[0] === 'prototype' && !stopped) {
    const end = [code, raw, tail, reason, signal, spec.limits?.timeoutMs] as const;
    const text = snapshotTextRedactor(hidden);
    diagnostics = loggedFailure(root, id, state === 'failed', diagnostics, end, text, redact);
  }
  const folder = typeof parsed?.folder === 'string' ? parsed.folder.replaceAll('\\', '/') : '';
  const files =
    /^(?:prototype\/snapshots\/)[\w/-]+$/.test(folder) && redact(folder) === folder
      ? [folder]
      : undefined;
  const compared = comparison && state === 'passed' ? captureComparison(parsed, hidden) : undefined;
  return {
    state,
    diagnostics,
    ...(result?.summary ? { summary: result.summary } : {}),
    ...(files ? { files } : {}),
    ...(compared ? { comparison: compared } : {}),
  };
}

/** Capture owns the sole raw callback. No progress text leaves; only counted scenes can leave. */
function captureSnapshot(
  child: ChildProcess,
  spec: CommandSpec,
  root: string,
  complete: (run: DiagnosticRun) => void,
  kill: (child: ChildProcess) => void,
  end?: () => void,
  signal?: AbortSignal,
  hidden: readonly string[] = [],
  kind?: 'change' | 'compare',
  id?: string,
) {
  // Before watchCommand's own close handler, which completes the run.
  let ended: string | undefined;
  child.once('close', (_code, name) => {
    ended = name ?? undefined;
  });
  watchCommand(
    child,
    spec,
    {
      complete: (code, raw, tail, reason) => {
        const aborted = signal?.aborted;
        complete(captured(root, spec, code, raw, tail, hidden, reason, kind, aborted, ended, id));
      },
      progress: () => {},
      end,
      kill,
    },
    undefined,
    signal,
    [],
    true,
  );
}

/** Legacy/imported run records are captured once on entry, never on state reads. */
export function captureRecordedRun(
  root: string,
  run: CommandRun | DiagnosticRun,
  compare = false,
  redact: SnapshotRedact = configuredSnapshotRedact(root),
): DiagnosticRun {
  if ('diagnostics' in run && run.diagnostics) return run;
  const comparison =
    compare && run.state === 'passed' && run.output
      ? comparisonSchema.safeParse(jsonOf(run.output))
      : undefined;
  return {
    state: run.state,
    ...(run.summary ? { summary: run.summary } : {}),
    ...(comparison?.success ? { comparison: comparison.data } : {}),
    ...(run.durationMs === undefined ? {} : { durationMs: run.durationMs }),
    diagnostics: snapshotFailure(root, run.problems, { compare, redact, total: run.problemCount }),
    ...(run.state === 'passed' && run.files ? { files: run.files } : {}),
  };
}

/** Merge check output is captured before a report or measurement callback sees it. */
export function captureMergeCheck(
  child: ChildProcess,
  spec: CommandSpec,
  root: string,
  complete: (
    ok: boolean,
    run: DiagnosticRun,
    checks: CheckMeasurement[],
    failure?: MergeFailure,
  ) => void,
  hidden: readonly string[],
  /** What the failure's output tail is redacted with; it throws when it cannot hide enough. */
  tailRedact: SnapshotRedact = snapshotTextRedactor(hidden),
  keep?: KeepOutput,
) {
  const started = Date.now();
  let signal: string | undefined;
  watchCommand(
    child,
    spec,
    {
      signalled: (name) => {
        signal = name;
      },
      complete: (code, raw, stderr) => {
        const result = mergeCheckResult(root, code, raw, hidden);
        // Only here is the raw output at hand: the failure is cut, redacted and bounded now.
        const failure = result.ok
          ? undefined
          : checkFailure(root, jsonOf(raw), stderr, snapshotRedactor(hidden), tailRedact, {
              signal,
              seconds: (Date.now() - started) / 1000,
              keep,
            });
        complete(result.ok, result.run, result.checks, failure);
      },
      progress: () => {},
      kill: () => {},
    },
    undefined,
    undefined,
    [],
    true,
  );
}

function mergeCheckResult(root: string, code: number, raw: string, hidden: readonly string[]) {
  const json = jsonOf(raw);
  const ok = code === 0 && json?.ok === true;
  const checks = Array.isArray(json?.checks)
    ? json.checks.filter((check) => check && typeof check === 'object')
    : [];
  const redact = snapshotRedactor(hidden);
  const diagnostics = checkDiagnostics(
    root,
    checks,
    redact,
    typeof json?.message === 'string' && !!json.message.trim(),
  );
  const { summary } = resultOf('change', code, raw);
  const run: DiagnosticRun = {
    state: ok ? 'passed' : 'failed',
    diagnostics,
    ...(summary ? { summary } : {}),
  };
  return {
    ok,
    run,
    checks: checks.map(
      (check): CheckMeasurement => ({
        command: checkName(root, check.command, redact),
        ok: check.ok === true,
        exitCode: Number.isInteger(check.exitCode) ? check.exitCode : null,
        ...(check.afterMerge === true ? { afterMerge: true as const } : {}),
      }),
    ),
  };
}

/** Even a host/fixture check callback has its raw record captured before its first consumer. */
export async function captureCheck(
  cwd: string,
  change: string,
  check: MergeTools['check'],
  measurements?: Parameters<MergeTools['check']>[3],
): Promise<DiagnosticRun> {
  let reported: DiagnosticRun | undefined;
  const redact = configuredSnapshotRedact(cwd);
  try {
    const ok = await check(
      cwd,
      change,
      (run) => {
        reported = captureRecordedRun(cwd, run, false, redact);
      },
      (checks) =>
        measurements?.(
          checks.map(
            ({ command, ok, exitCode, afterMerge }): CheckMeasurement => ({
              command: checkName(cwd, command, redact),
              ok,
              exitCode,
              ...(afterMerge ? { afterMerge } : {}),
            }),
          ),
        ),
    );
    return {
      ...(reported ?? { diagnostics: snapshotFailure(cwd, [], { sentence: 'ui.checks.failed' }) }),
      state: ok === true ? 'passed' : 'failed',
    };
  } catch {
    return {
      state: 'failed',
      diagnostics: snapshotFailure(cwd, [], { sentence: 'ui.checks.failed' }),
    };
  }
}
