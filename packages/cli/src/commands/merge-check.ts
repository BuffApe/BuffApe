import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Check } from './change.ts';
import type { MergeFailure } from './change-merge-failure.ts';
import { mergeLog } from './change-merge-log.ts';
import { checkoutRoot, commandEnvironment } from './ui/command-environment.ts';
import {
  captureMergeCheck,
  captureRecordedRun,
  type DiagnosticRun,
} from './ui/snapshot-diagnostics.ts';
import { type SnapshotRedact, snapshotTextRedactor } from './ui/snapshot-redaction.ts';

const BIN = fileURLToPath(new URL('../../bin/ape.mjs', import.meta.url));

/**
 * What the primary checkout's own settings hide (its `.env`, its environment): a linked checkout's
 * checks never receive them, but a check can read that checkout's files by path, and its output is
 * shown. The primary checkout is where Git keeps the repository, whether or not main is checked
 * out in it. Throws when they cannot be read.
 */
function mainHidden(cwd: string): readonly string[] {
  const root = checkoutRoot(cwd);
  return commandEnvironment(root, process.env, false).hidden;
}

/**
 * Redacts what the checks of `cwd` and the primary checkout hide. When either cannot be read it
 * throws, so no output is shown at all.
 */
export function mergeRedactor(cwd: string): SnapshotRedact {
  const hidden = [...commandEnvironment(cwd).hidden, ...mainHidden(cwd)];
  return snapshotTextRedactor(hidden);
}
/**
 * The settings are read when a tail is first redacted (a failure), not on every merge; when they
 * cannot be read the redactor throws, so no output is shown.
 */
export const refusing = (cwd: string): SnapshotRedact => {
  let redactor: SnapshotRedact | undefined;
  return (text) => {
    redactor ??= (() => {
      try {
        return mergeRedactor(cwd);
      } catch {
        return () => {
          throw new Error('settings unreadable');
        };
      }
    })();
    return redactor(text);
  };
};

/**
 * The same isolated checker, optionally publishing its redacted result to the studio. With
 * `failed`, a failure's whole output is also kept in the main checkout's log; a pass removes it.
 */
export async function mergeCheck(
  cwd: string,
  change: string,
  report?: (run: DiagnosticRun) => void,
  measurements?: (checks: Check[]) => void,
  /** Why it failed: the failing check's name, exit code and a bounded, redacted tail. */
  failed?: (failure: MergeFailure) => void,
): Promise<boolean> {
  try {
    const scope = commandEnvironment(cwd);
    const redact = refusing(cwd);
    // Only a caller that tells a person why gets a log of it.
    const keep = failed && mergeLog(cwd, change, redact);
    const child = spawn(process.execPath, [BIN, 'change', change, '--check', '--json'], {
      cwd,
      windowsHide: true,
      env: scope.environment,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return await new Promise<boolean>((resolve) => {
      captureMergeCheck(
        child,
        { program: 'ape', args: ['change', change, '--check', '--json'], json: true },
        cwd,
        (ok, run, checks, failure) => {
          // A pass removes the change's older log.
          if (ok) keep?.();
          measurements?.(checks);
          report?.(run);
          if (failure) failed?.(failure);
          resolve(ok);
        },
        scope.hidden,
        redact,
        keep,
      );
    });
  } catch {
    report?.(captureRecordedRun(cwd, { state: 'failed' }));
    failed?.({ kind: 'start', tail: '' });
    return false;
  }
}
