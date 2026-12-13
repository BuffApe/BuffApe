import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkEvent, type UsageEvent } from '@buffcore/analytics';
import { configHome } from './commands/port-claims.ts';

/**
 * The usage log (C7): `usage-log.jsonl` beside `community.json` in `ape`'s config folder. It is the
 * queue and the record at once: each event is written as it is made (`queued`), then marked `sent`
 * when the home took its batch, or `dropped` when it could not go within a day. It keeps the last
 * `KEEP` entries, and holds only events that passed the package's check.
 */

export type LogState = 'queued' | 'sent' | 'dropped';
/** `sentAt`: when the home took it, which the daily share counts by. */
export type LogEntry = UsageEvent & { state: LogState; sentAt?: string };

const FILE = 'usage-log.jsonl';
export const KEEP = 1000;

export const logFile = (home = configHome()) => join(home, FILE);

/** The log, oldest first; a line that isn't a checked event is skipped. */
export function readLog(home?: string): LogEntry[] {
  let text = '';
  try {
    text = readFileSync(logFile(home), 'utf8');
  } catch {
    return [];
  }
  return text.split('\n').flatMap((line) => {
    try {
      const value = JSON.parse(line) as { state?: unknown; sentAt?: unknown };
      const event = checkEvent(value);
      const { state, sentAt } = value;
      if (!event || (state !== 'queued' && state !== 'sent' && state !== 'dropped')) return [];
      return [{ ...event, state, ...(typeof sentAt === 'string' ? { sentAt } : {}) }];
    } catch {
      return [];
    }
  });
}

/** Adds one checked event, queued. */
export function appendLog(event: UsageEvent, home = configHome()): void {
  mkdirSync(home, { recursive: true });
  appendFileSync(logFile(home), `${JSON.stringify({ ...event, state: 'queued' })}\n`);
}

/** Marks every waiting entry `dropped`, so it never leaves: off, an off switch, or forget. */
export function dropQueued(home?: string): void {
  const log = readLog(home);
  if (!log.some((entry) => entry.state === 'queued')) return;
  writeLog(
    log.map((entry) => (entry.state === 'queued' ? { ...entry, state: 'dropped' } : entry)),
    home,
  );
}

/** Writes the whole log (its last `KEEP` entries), atomically. */
export function writeLog(entries: LogEntry[], home = configHome()): void {
  mkdirSync(home, { recursive: true });
  const file = logFile(home);
  const temporary = `${file}.${process.pid}.tmp`;
  const kept = entries.slice(-KEEP);
  writeFileSync(temporary, kept.map((entry) => `${JSON.stringify(entry)}\n`).join(''));
  renameSync(temporary, file);
}
