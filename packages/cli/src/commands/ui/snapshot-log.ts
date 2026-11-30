import type { SafeDiagnostics } from '@buffcore/contracts/workbench';
import { commandT as t } from './commands.ts';
import { keepLog } from './log-file.ts';
import { snapshotFailure } from './snapshot-problems.ts';
import type { SnapshotRedact } from './snapshot-redaction.ts';

/** Where a failed run's output stays, from the root the run drew in: one file for each runner. */
export const snapshotLogPath = (id?: string) =>
  `.ape/logs/snapshot-failed-${(id ?? 'run').replaceAll(/[^A-Za-z0-9._-]/g, '-').slice(0, 60)}.log`;

/** A path piece that may hold spaces only when a later word still holds a separator. */
const WORD = String.raw`[^\s"'<>|]*`;
const MORE = String.raw`(?: [^\s"'<>|\\/]*[\\/]${WORD})*`;
const DRIVE = new RegExp(String.raw`(?<![A-Za-z0-9])[A-Za-z]:(?:\\\\|[\\/])${WORD}${MORE}`, 'g');
const UNC = new RegExp(String.raw`(?<![\w:./~-])(?:\\\\+|//)[\w.$@-]+[\\/]${WORD}${MORE}`, 'g');
const QUOTED = /(["'])((?:[A-Za-z]:(?:\\\\|[\\/])|\\\\+[\w.$@-]+[\\/])[^"'\r\n<>|]*)\1/g;
const ROOTED = /(?<![\w:./~-])\/(?:[\w.@-]+\/)+[\w.@-]*/g;
const TRAIL = /[)\],.;:]+$/;
const regexSafe = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/** The run's own root becomes a relative path; any other absolute path is hidden. */
export function scrubPaths(text: string, root: string): string {
  const own = root.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
  const swap = (found: string) => {
    const trail = TRAIL.exec(found)?.[0] ?? '';
    const path = found.slice(0, found.length - trail.length).replaceAll(/\\\\|\\/g, '/');
    const low = path.toLowerCase();
    if (low === own) return `.${trail}`;
    if (low.startsWith(`${own}/`)) return `${path.slice(own.length + 1)}${trail}`;
    return `[path]${trail}`;
  };
  // The own root first, so a space in it cannot cut the path short.
  const mine = new RegExp(
    String.raw`(?<![\w./~-])${own.split('/').map(regexSafe).join(String.raw`(?:\\\\|[\\/])`)}(?:(?:\\\\|[\\/])(${WORD}))?(?![\w-]|\.\w)`,
    'gi',
  );
  return text
    .replace(mine, (_all, tail: string | undefined) => {
      const rest = tail ?? '';
      const trail = TRAIL.exec(rest)?.[0] ?? '';
      const path = rest.slice(0, rest.length - trail.length).replaceAll(/\\\\|\\/g, '/');
      return `${path || '.'}${trail}`;
    })
    .replace(QUOTED, (_all, quote: string, path: string) => `${quote}${swap(path)}${quote}`)
    .replace(UNC, swap)
    .replace(DRIVE, swap)
    .replace(ROOTED, swap);
}

/** How a run ended: its code, its result on stdout, the rest it printed, then why it was cut short. */
export type RunEnd = readonly [
  code: number,
  stdout: string,
  rest: string,
  reason: 'timeout' | 'output' | undefined,
  /** The signal that ended the child, when one did. */
  signal: string | undefined,
  /** The run's own time limit (ms), when it had one. */
  limitMs: number | undefined,
];

/**
 * A failed run's output stays in the root, redacted and with its paths hidden or made relative,
 * so a person can read what happened (see `keepLog`); this runner's pass removes its own.
 */
function keepSnapshotLog(
  root: string,
  id: string | undefined,
  failed: boolean,
  end: RunEnd,
  redact: (text: string) => string,
): boolean {
  const text = () =>
    `${scrubPaths([end[1], end[2]].filter(Boolean).map(redact).join('\n'), root)}\n`;
  return keepLog(root, snapshotLogPath(id), failed ? text : undefined);
}

/** The one finding that names a failed run's cause and its log (generated words, a fixed path). */
function logFinding(id: string | undefined, [code, , , reason, signal, limitMs]: RunEnd) {
  const message = reason
    ? reason === 'timeout'
      ? limitMs
        ? t('ui.snapshot.log.timeout', { minutes: limitMs / 60_000 })
        : t('ui.snapshot.log.timeoutAny')
      : t('ui.snapshot.log.output')
    : signal && /^SIG[A-Z0-9]+$/.test(signal)
      ? t('ui.snapshot.log.signal', { signal })
      : code === 0
        ? t('ui.snapshot.log.noReport')
        : t('ui.snapshot.log.exit', { code });
  return { path: snapshotLogPath(id), line: 1, message };
}

/** The sentences of a failed run that lists no finding of its own. */
const OPEN = new Set([
  'ui.snapshot.failed.empty',
  'ui.snapshot.failed.timeout',
  'ui.snapshot.failed.output',
]);

/**
 * A failed run's output is kept in a file; where the run has no finding to show, the file is the
 * finding, with the cause; a run that lists findings of its own is as it was. A pass removes
 * this runner's older log.
 */
export function loggedFailure(
  root: string,
  id: string | undefined,
  failed: boolean,
  diagnostics: SafeDiagnostics,
  end: RunEnd,
  text: SnapshotRedact,
  redact: SnapshotRedact,
): SafeDiagnostics {
  const kept = keepSnapshotLog(root, id, failed, end, text);
  if (!kept) return diagnostics;
  if (OPEN.has(diagnostics.sentence ?? ''))
    return snapshotFailure(root, [logFinding(id, end)], { redact, reason: end[3] });
  return diagnostics;
}
