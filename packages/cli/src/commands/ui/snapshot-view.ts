import type { CommandRun, Runs } from '@buffcore/admin-shell/workbench';
import {
  type DiagnosticSentence,
  type SafeDiagnostics,
  snapshotAccessSentenceSchema,
} from '@buffcore/contracts/workbench';
import { t as mergeT } from '../change-merge.en.ts';
import { failureText, type MergeFailure } from '../change-merge-failure.ts';
import { number, t as prototypeT } from '../prototype/messages.ts';
import { checkNotice, t as checkT } from './command-environment.en.ts';
import { commandT as t } from './commands.ts';
import type { DiagnosticRun, StoredRuns } from './snapshot-diagnostics.ts';

function sentenceText(key: DiagnosticSentence, diagnostics: SafeDiagnostics): string {
  const [first, second] = diagnostics.subjects ?? [];
  if (key === 'prototype.checkoutChanged')
    return first && second
      ? prototypeT(key, { before: first, after: second })
      : t('ui.snapshot.sourceChanged');
  if (key === 'ui.snapshot.failed.keptScene') {
    const scene = first?.replaceAll('\n', ' ');
    const finding = diagnostics.findings[0];
    return scene && finding
      ? t(key, { scene, path: finding.path })
      : t('ui.snapshot.failed.problems');
  }
  if (key === 'prototype.milestonePending') return prototypeT(key);
  const access = snapshotAccessSentenceSchema.safeParse(key);
  if (access.success) return prototypeT(access.data);
  if (key === 'change.merge.locked' || key === 'change.merge.releasing')
    return mergeT(key, { path: '.git/ape-merge.lock' });
  if (key === 'ui.compare.noFromSnapshot' || key === 'ui.compare.noToSnapshot')
    return t(key, {
      version: diagnostics.version === undefined ? 'unknown' : number(diagnostics.version),
    });
  return key.startsWith('checks.')
    ? checkT(key as Extract<DiagnosticSentence, `checks.${string}`>)
    : t(
        key as Exclude<
          DiagnosticSentence,
          `checks.${string}` | `change.${string}` | `prototype.${string}`
        >,
      );
}

/** Compatibility fields contain only typed findings and generated words. No parsing here. */
export function diagnosticsView(diagnostics: SafeDiagnostics) {
  return {
    problems: diagnostics.findings.map((finding) => ({ ...finding, line: finding.line ?? 1 })),
    problemCount: diagnostics.total,
    output: diagnostics.sentence ? sentenceText(diagnostics.sentence, diagnostics) : '',
  };
}
function checkText(diagnostics: SafeDiagnostics): string {
  const checks = diagnostics.checks
    ?.map(({ command, lines }) => `$ ${command}\n${lines.join('\n')}`)
    .join('\n');
  return [checks, diagnostics.notice ? checkNotice(diagnostics.notice === 'afterMerge') : undefined]
    .filter(Boolean)
    .join('\n');
}
export function diagnosticsText(diagnostics: SafeDiagnostics): string {
  const { problems, output } = diagnosticsView(diagnostics);
  if (diagnostics.checks) return checkText(diagnostics) || output;
  const lines = problems.map(
    ({ path, line, message }) => `${path}${line === undefined ? '' : `:${line}`}  ${message}`,
  );
  const more = diagnostics.total - problems.length;
  if (more > 0) lines.push(t('ui.snapshot.more', { count: more }));
  if (diagnostics.sentence === 'ui.snapshot.failed.keptScene') lines.unshift(output);
  return lines.length ? lines.join('\n') : (output ?? '');
}
export function runView(run: CommandRun | DiagnosticRun): CommandRun {
  if (!('diagnostics' in run) || !run.diagnostics) return run;
  const { diagnostics, comparison, ...rest } = run;
  const checkOutput = checkText(diagnostics);
  if (rest.state === 'running') return rest;
  if (diagnostics.checks)
    return {
      ...rest,
      ...(rest.state === 'failed' ? diagnosticsView(diagnostics) : {}),
      ...(checkOutput ? { output: checkOutput } : {}),
    };
  if (rest.state === 'passed')
    return { ...rest, ...(comparison ? { output: JSON.stringify(comparison) } : {}) };
  return { ...rest, ...diagnosticsView(diagnostics) };
}
export const visibleRuns = (runs: StoredRuns): Runs =>
  Object.fromEntries(Object.entries(runs).map(([id, run]) => [id, runView(run)]));

export function mergeView<
  T extends {
    ok?: boolean;
    detail?: string;
    diagnostics?: SafeDiagnostics;
    reason?: string;
    commit?: string;
    failure?: MergeFailure;
  },
>(result: T) {
  // The studio's notice is one line: the sentence and the last line of the tail. `failure.tail`
  // keeps all of it for a program, and `mergeText` shows all of it in the CLI.
  if (result.failure)
    return { ...result, detail: failureText(result.detail ?? '', result.failure, true) };
  if (!result.diagnostics) return result;
  const { diagnostics, ...rest } = result;
  return { ...rest, detail: mergeText(result) };
}
export function mergeText(result: {
  detail?: string;
  diagnostics?: SafeDiagnostics;
  reason?: string;
  commit?: string;
  failure?: Pick<MergeFailure, 'tail'>;
}): string {
  if (!result.diagnostics) return failureText(result.detail ?? '', result.failure);
  const { sentence, subjects } = result.diagnostics;
  const context =
    sentence === 'ui.snapshot.failed.keptScene' || sentence === 'prototype.checkoutChanged'
      ? undefined
      : subjects?.join(', ');
  const reason = [context, diagnosticsText(result.diagnostics)].filter(Boolean).join(': ');
  if (!result.commit) return reason;
  return checkT(
    result.reason === 'busy' ? 'checks.snapshot.mergedBusy' : 'checks.snapshot.failed',
    { commit: result.commit, reason },
  );
}

export const snapshotGateText = (commit: string, diagnostics: SafeDiagnostics) =>
  checkT('checks.snapshot.failed', { commit, reason: diagnosticsText(diagnostics) });
