import { posix } from 'node:path';
import type { SafeDiagnostics } from '@buffcore/contracts/workbench';
import { safeDiagnosticsSchema } from '@buffcore/contracts/workbench';
import { commandT as t } from './commands.ts';
import { normalizeSnapshotText } from './snapshot-normalize.ts';
import { snapshotFailure } from './snapshot-problems.ts';
import type { SnapshotRedact } from './snapshot-redaction.ts';
import { allowedMessage, stackFrame } from './snapshot-tokens.ts';

function productToken(root: string, token: string, redact: SnapshotRedact): string | undefined {
  const value = token.replace(/^["']|["',;)]$/gu, '');
  if (!/^[\p{L}\p{N}_.@-]+(?:[/\\][\p{L}\p{N}_.@-]+)+(?:[:][\d:]+)?$/u.test(value)) return;
  const path = value.replace(/:\d+(?::\d+)?$/u, '');
  const normalized = posix.normalize(path.replaceAll('\\', '/'));
  if (normalized === '..' || normalized.startsWith('../')) return;
  const found = snapshotFailure(
    root,
    [{ path: normalized, line: 1, message: t('ui.checks.command') }],
    {
      redact,
    },
  ).findings[0];
  return found ? token.replace(value, `${found.path}${value.slice(path.length)}`) : undefined;
}
function safeWords(
  root: string,
  text: string,
  redact: SnapshotRedact,
  command = false,
): string | undefined {
  const parts = text.split(/(\s+)/u).map((token) => {
    if (!token.trim()) return token;
    const word = command ? token.replace(/^-+/u, '') : token;
    return allowedMessage(word) ? token : productToken(root, token, redact);
  });
  return parts.some((part) => part === undefined) ? undefined : parts.join('');
}
export function checkName(root: string, value: unknown, redact: SnapshotRedact): string {
  try {
    const safe: unknown = JSON.parse(redact(JSON.stringify([value])));
    const name = Array.isArray(safe) && typeof safe[0] === 'string' ? safe[0] : '';
    return safeWords(root, name, redact, true) || t('ui.checks.command');
  } catch {
    return t('ui.checks.command');
  }
}
function safeLine(root: string, line: string, redact: SnapshotRedact): string {
  if (stackFrame(line)) return t('ui.snapshot.finding.hidden');
  const words = safeWords(root, line, redact);
  if (words !== undefined) return words;
  const findings = snapshotFailure(root, [{ detail: line }], { redact }).findings;
  return findings.length
    ? findings.map(({ path, line, message }) => `${path}:${line}  ${message}`).join('\n')
    : t('ui.snapshot.finding.hidden');
}
/** Whole check records are redacted before splitting tails; only allowed lines and names leave. */
export function checkDiagnostics(
  root: string,
  values: unknown[],
  redact: SnapshotRedact,
  notice = false,
): SafeDiagnostics {
  let checks: Record<string, unknown>[] = [];
  try {
    const safe: unknown = JSON.parse(redact(JSON.stringify(values)));
    if (Array.isArray(safe)) checks = safe.filter((value) => value && typeof value === 'object');
  } catch {
    /* A broken settings read permits no source text. */
  }
  const failures = checks.filter((check) => check.ok !== true && check.afterMerge !== true);
  const located = snapshotFailure(
    root,
    failures.map((check) => ({ detail: check.output })),
    { redact },
  );
  return safeDiagnosticsSchema.parse({
    findings: located.findings,
    total: located.total,
    sentence: 'ui.checks.failed',
    checks: failures.map((check) => {
      const command = typeof check.command === 'string' ? normalizeSnapshotText(check.command) : '';
      const readable = command && safeWords(root, command, redact, true);
      return {
        command: readable || t('ui.checks.command'),
        lines:
          typeof check.output === 'string'
            ? normalizeSnapshotText(check.output)
                .trim()
                .split('\n')
                .slice(-60)
                .filter(Boolean)
                .map((line) => safeLine(root, line, redact))
            : [],
      };
    }),
    ...(checks.some((check) => check.afterMerge === true)
      ? { notice: 'afterMerge' }
      : notice
        ? { notice: 'checks' }
        : {}),
  });
}
