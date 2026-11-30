import assert from 'node:assert/strict';
import type { CommandRun } from '@buffcore/admin-shell/workbench';
import { captureRecordedRun, type DiagnosticRun } from '../commands/ui/snapshot-diagnostics.ts';
import {
  snapshotFailure as capture,
  failedSnapshotResult as parse,
} from '../commands/ui/snapshot-problems.ts';
import { snapshotRedactor } from '../commands/ui/snapshot-redaction.ts';
import { diagnosticsView, runView } from '../commands/ui/snapshot-view.ts';

export const snapshotFailure = (
  root: string,
  values: Parameters<typeof capture>[1] = [],
  options: Parameters<typeof capture>[2] = {},
) => diagnosticsView(capture(root, values, { redact: snapshotRedactor([]), ...options }));
export const failedSnapshotResult = (...args: Parameters<typeof parse>) => {
  const diagnostics = parse(args[0], args[1], args[2], args[3] ?? snapshotRedactor([]), args[4]);
  return { source: diagnosticsView(diagnostics).problems, view: diagnosticsView(diagnostics) };
};
export function snapshotRunView(run: CommandRun | DiagnosticRun | undefined): CommandRun {
  assert(run);
  return runView(run);
}

export const diagnosticRun = (run: CommandRun): DiagnosticRun =>
  captureRecordedRun('/fixture', run, false, snapshotRedactor([]));
