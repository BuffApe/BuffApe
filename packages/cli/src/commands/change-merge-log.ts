// The local log of a refused merge's failing check, in the main checkout: it outlives the
// temporary merge checkout the check may have run in.
import { redactedLog } from './change-merge-redact.ts';
import { checkoutRoot } from './ui/command-environment.ts';
import { keepLog } from './ui/log-file.ts';
import { scrubPaths } from './ui/snapshot-log.ts';
import type { SnapshotRedact } from './ui/snapshot-redaction.ts';

export type LogPath = `.ape/logs/${string}`;
/** What became of a failing check's output: where it is, or that it could not be made safe. */
export interface LogKept {
  log?: LogPath;
  noLog?: true;
}
/** Keeps one output; without one (a pass) the change's older log is removed. */
export type KeepOutput = (output?: string) => LogKept;

export const mergeLogPath = (change: string): LogPath =>
  `.ape/logs/merge-failed-${change.replaceAll(/[^A-Za-z0-9._-]/g, '-').slice(0, 60)}.log`;

/** The mark `ape change --check --json` writes on stderr before each check's output. */
export const checkMark = (index: number) => `[ape check ${index}]`;

/**
 * One check's whole output out of the run's stderr: from its mark to the mark of the next check
 * that ran. Without its mark (nothing was written) the answer is nothing.
 */
export function checkSection(
  stderr: string,
  checks: (Record<string, unknown> | undefined)[],
  index: number,
): string | undefined {
  const start = stderr.indexOf(`\n${checkMark(index)} `);
  if (start === -1) return;
  const next = checks.findIndex((check, i) => i > index && check && check.afterMerge !== true);
  const end = next === -1 ? -1 : stderr.indexOf(`\n${checkMark(next)} `, start + 1);
  return stderr.slice(start + 1, end === -1 ? stderr.length : end);
}

/**
 * The writer for the checks of `cwd`. The text is redacted as the tail is, then its paths are
 * hidden or made relative, as the snapshot's log does. A log that cannot be written changes
 * nothing; one that cannot be redacted is not written, and the answer says so.
 */
export const mergeLog =
  (cwd: string, change: string, redact: SnapshotRedact): KeepOutput =>
  (output) => {
    try {
      const root = checkoutRoot(cwd);
      const path = mergeLogPath(change);
      // First, so a failure to make this one never leaves an older log standing for it.
      keepLog(root, path);
      if (!output?.trim()) return {};
      let safe: string;
      try {
        safe = redactedLog(output, redact);
      } catch {
        return { noLog: true };
      }
      const text = () => `${scrubPaths(safe, cwd)}\n`;
      return keepLog(root, path, text, true) ? { log: path } : {};
    } catch {
      return {};
    }
  };
