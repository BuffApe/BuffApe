import { redactText } from '@buffcore/server';
import { scrubLaunchIds } from './launch-ids.ts';

export const TURN_DIAGNOSTIC_BYTES = 64 * 1024;

/** Bound a turn's diagnostics without cutting into a UTF-8 character. */
export function turnDiagnosticTail(text: string): string {
  const bytes = Buffer.from(text.slice(-TURN_DIAGNOSTIC_BYTES));
  let start = Math.max(0, bytes.length - TURN_DIAGNOSTIC_BYTES);
  while (start < bytes.length && ((bytes[start] ?? 0) & 0xc0) === 0x80) start++;
  return bytes.toString('utf8', start);
}

/** Paths keep ordinary long segments and hashes; only recognizable token formats are secrets. */
export function pathText(raw: string): string {
  return raw
    .replace(/\p{Cc}/gu, '')
    .replace(
      /\b(?:(?:sk|pk|rk)[-_][A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16}|npm_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})\b/g,
      '[redacted]',
    )
    .slice(0, 2000);
}

/** Extend BuffCore's free-text scrubber for opaque secrets and labelled short credentials. */
export function diagnosticText(raw: string): string {
  const text = scrubLaunchIds(raw)
    // First, while the name is whole: NAME=value of any name length (DB_PASSWORD=, a registry's
    // _auth= or token line). It starts only where a word starts, so the scan stays linear.
    .replace(
      /(?<![\w.-])([\w.-]*(?:api[_-]?key|access[_-]?token|secret|token|password)|_auth)(["']?\s*[:=]\s*["']?)[^\s"',;}\]]+/gi,
      '$1$2[redacted]',
    )
    .replace(/\b[\da-f]{32,}\b/gi, '[redacted]')
    .replace(/\b[A-Za-z0-9+/_-]{40,}={0,2}/g, '[redacted]');
  return redactText(text);
}

export function diagnosticDetail(raw: string): string {
  return diagnosticText(raw).slice(0, 4000);
}

/** Keep structured event numbers and JSON valid while scrubbing strings and credential fields. */
export function diagnosticEvent(raw: string): string {
  try {
    return JSON.stringify(
      JSON.parse(raw, (key, value: unknown) => {
        if (/^(?:api[_-]?key|access[_-]?token|secret|token|password)$/i.test(key))
          return '[redacted]';
        return typeof value === 'string' ? diagnosticText(value) : value;
      }),
    );
  } catch {
    return diagnosticText(raw);
  }
}
