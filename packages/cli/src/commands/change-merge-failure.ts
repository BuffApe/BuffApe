import { t } from './change-merge.en.ts';
import type { MergeResult } from './change-merge.ts';
import { killedText, type StopSignal, stopSignal } from './change-merge-killed.ts';
import { checkSection, type KeepOutput, type LogKept } from './change-merge-log.ts';
import { boundedTail, redactedEnd } from './change-merge-redact.ts';
import { turboTasks } from './change-merge-turbo.ts';
import type { InstallFailureKind } from './merge-install.ts';
import { checkName } from './ui/snapshot-check-diagnostics.ts';
import type { SnapshotRedact } from './ui/snapshot-redaction.ts';

export { boundedTail, cut } from './change-merge-redact.ts';

/**
 * Why the checks of a merge refused it. Closed: a new reason is a new word here. Nothing produces
 * `timeout` yet (no limit applies to the checks); it is here for the host to decide. The
 * `install*` kinds are the merged commit's install, before its checks (`installMerged`).
 */
export type FailureKind = 'check' | 'start' | 'timeout' | 'changed' | InstallFailureKind;
/**
 * Where a refused merge's checks stopped. `tail` is the free-text field of a merge result: the
 * last lines of the failing check's output (or the name of the package an install refused),
 * redacted and bounded (see `boundedTail`). It lives in the merge result only; no state file, run
 * record, chat or Autopilot message keeps the whole of it. The failing check's whole output,
 * redacted the same way, is kept in one local file, `log` (its bound: see `redactedLog`).
 */
export interface MergeFailure extends LogKept {
  kind: FailureKind;
  /** The failing check's label; for `installRefused`, the rule (`InstallRefusal`). */
  name?: string;
  exitCode?: number | null;
  seconds?: number;
  /** Set when a signal stopped the check (or the whole check run): see `killedText`. */
  signal?: StopSignal;
  /**
   * The failed `package#task`s turbo named in the check's output, redacted as the tail is; absent
   * when it named none. The refusal's sentence lists them, so it holds output text too.
   */
  tasks?: string[];
  tail: string;
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;

/**
 * The failed tasks turbo named in one check's output, read only after the tail's whole redaction:
 * a name that it changes is no task name. None when the output cannot be redacted.
 */
function failedTasks(output: unknown, redact: SnapshotRedact): { tasks?: string[] } {
  if (typeof output !== 'string') return {};
  try {
    const tasks = turboTasks(redactedEnd(output, redact) ?? '');
    return tasks.length ? { tasks } : {};
  } catch {
    return {};
  }
}

/** The first failing check of `ape change --check --json`, or why that command gave none. */
export function checkFailure(
  root: string,
  json: Record<string, unknown> | null,
  stderr: string,
  redact: SnapshotRedact,
  tailRedact: SnapshotRedact,
  /** How the child itself ended, and what keeps the failing check's whole output in a log. */
  ended?: { signal?: unknown; seconds?: number; keep?: KeepOutput },
): MergeFailure {
  const list = (value: unknown) => (Array.isArray(value) ? value.map(record) : []);
  const checks = list(json?.checks);
  const index = checks.findIndex((c) => c && c.ok !== true && c.afterMerge !== true);
  const check = checks[index];
  if (check) {
    const signal = stopSignal(check.signal);
    const printed = typeof check.output === 'string' ? check.output : undefined;
    return {
      kind: 'check',
      name: checkName(root, check.command, redact),
      exitCode: Number.isInteger(check.exitCode) ? (check.exitCode as number) : null,
      ...(signal
        ? {
            signal,
            seconds: Number.isFinite(check.seconds) ? Math.round(check.seconds as number) : 0,
          }
        : {}),
      ...failedTasks(check.output, tailRedact),
      ...ended?.keep?.(checkSection(stderr, checks, index) ?? printed),
      tail: boundedTail(check.output, tailRedact),
    };
  }
  const proof = list(json?.proofs).find((p) => p && p.ok !== true);
  if (proof)
    return {
      kind: 'check',
      name: checkName(root, proof.name, redact),
      exitCode: null,
      ...ended?.keep?.(typeof proof.detail === 'string' ? proof.detail : undefined),
      tail: boundedTail(proof.detail, tailRedact),
    };
  // The command itself was stopped (out of memory, a person): it started, so it is not "could not start".
  const stopped = stopSignal(ended?.signal);
  if (stopped)
    return {
      kind: 'check',
      signal: stopped,
      seconds: Math.round(ended?.seconds ?? 0),
      ...ended?.keep?.(stderr),
      tail: boundedTail(stderr, tailRedact),
    };
  // No result at all: the command could not start (a missing package, a broken file): its error.
  const error = typeof json?.error === 'string' ? json.error : undefined;
  return {
    kind: 'start',
    ...ended?.keep?.([error, stderr].filter(Boolean).join('\n')),
    tail: boundedTail(error ?? stderr, tailRedact),
  };
}

/** A fixed sentence for the cause; a tail that names a missing package gets the fix, never echoed. */
const reasonKey = ({ kind, tail }: MergeFailure) =>
  kind === 'changed'
    ? 'change.merge.why.changed'
    : bareMissing(tail)
      ? 'change.merge.why.missing'
      : 'change.merge.why.start';

/**
 * Node's "Cannot find package 'x'" (or module) for a bare package name. A path (a generated file the
 * checkout lacks), `node:`, `file:`, a drive or a redacted name is another cause: no install helps.
 */
function bareMissing(tail: string): boolean {
  for (const [, name] of tail.matchAll(/Cannot find (?:package|module) '([^']+)'/gi))
    if (name && !/^(?:[./~\\[]|[A-Za-z]:|file:|node:)/.test(name)) return true;
  return false;
}

/** The sentence for each rule an install refused by (`InstallRefusal`). */
const REFUSED: Record<string, Parameters<typeof t>[0]> = {
  link: 'change.merge.why.link',
  setting: 'change.merge.why.setting',
  patch: 'change.merge.why.patch',
  manifest: 'change.merge.why.manifest',
  package: 'change.merge.why.package',
};

/** The fixed sentence for a failure; only a check's label and a number are filled in. */
function because(failure: MergeFailure): string {
  const seconds = failure.seconds ?? 0;
  switch (failure.kind) {
    case 'check':
      if (failure.signal) return killedText(failure.name, failure.signal, seconds);
      return t('change.merge.why.check', {
        name: failure.name ?? '',
        code: failure.exitCode ?? '?',
      });
    case 'timeout':
      return t('change.merge.why.slow', { seconds });
    case 'install':
      return t('change.merge.why.install');
    case 'installTimeout':
      return t('change.merge.why.installSlow', { seconds });
    case 'installRefused':
      return t(REFUSED[failure.name ?? ''] ?? 'change.merge.why.link');
    default:
      return t(reasonKey(failure));
  }
}

const SHOWN = 8;

/** The failed tasks and the log's path, after the reason; nothing when there is neither. */
function evidence({ tasks, log, noLog }: MergeFailure): string[] {
  const more = (tasks?.length ?? 0) - SHOWN;
  const listed = [
    ...(tasks?.slice(0, SHOWN) ?? []),
    ...(more > 0 ? [t('change.merge.more', { count: more })] : []),
  ].join(', ');
  return [
    ...(listed ? [t('change.merge.why.tasks', { tasks: listed })] : []),
    ...(log ? [t('change.merge.why.log', { path: log })] : []),
    ...(noLog ? [t('change.merge.why.noLog')] : []),
  ];
}

/** The refusal for failed checks, with the reason when there is one. Without it, the old words. */
export function failedChecks(
  where: 'before' | 'after',
  failure?: MergeFailure,
): MergeResult & { ok: false; detail: string; diagnostics?: never } {
  const installing = failure?.kind.startsWith('install');
  const base = t(
    where === 'before'
      ? 'change.merge.before'
      : installing
        ? 'change.merge.install'
        : 'change.merge.after',
  );
  if (!failure) return { ok: false, reason: 'checks', detail: base };
  const detail = [base, because(failure), ...evidence(failure)].join(' ');
  return { ok: false, reason: 'checks', detail, failure };
}

/**
 * The words a person reads under a refusal: the sentence, then what failed. A banner takes only the
 * tail's last line (the error, usually), capped; the CLI and `--json` carry all of it.
 */
export const failureText = (
  detail: string,
  failure?: Pick<MergeFailure, 'tail'>,
  lastLine = false,
) => {
  if (!failure) return detail;
  const last = [...(failure.tail.split('\n').at(-1) ?? '')].slice(0, 160).join('');
  const shown = lastLine ? last : failure.tail;
  return `${detail}\n${t('change.merge.tail')}\n${shown || t('change.merge.tailNone')}`;
};
