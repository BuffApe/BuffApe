// A job's log: what its build printed, line by line with every secret value replaced, in one file
// per job. A client reads it from any byte offset while the build runs.
import { createWriteStream } from 'node:fs';
import { open } from 'node:fs/promises';

export const REDACTED = '[secret]';
/** The lines kept in memory for a failed build's last error lines. */
const TAIL = 400;
/** A line longer than this is written as it stands (a build that prints no newlines). */
const LONGEST = 64 * 1024;
/** The most a read returns at once. */
export const CHUNK = 1024 * 1024;

/** Hide the union of all occurrences in the original text, including touching spans. */
function hideSecrets(text: string, values: readonly string[]): string {
  const spans: [number, number][] = [];
  for (const value of values)
    for (let at = text.indexOf(value); at !== -1; at = text.indexOf(value, at + 1))
      spans.push([at, at + value.length]);
  let out = '';
  let end = 0;
  for (const [start, stop] of spans.sort((a, b) => a[0] - b[0])) {
    if (start > end || end === 0) out += `${text.slice(end, start)}${REDACTED}`;
    end = Math.max(end, stop);
  }
  return out + text.slice(end);
}

/** Each nonempty line of each secret value is hidden. */
export function redactor(secrets: Record<string, string>): (text: string) => string {
  const values = Object.values(secrets)
    .flatMap((value) => value.split(/\r\n|\r|\n/))
    .filter(Boolean);
  return (text) => hideSecrets(text, values);
}

export interface Log {
  write: (text: string) => void;
  /** The last lines written, already redacted. */
  tail: string[];
  close: () => Promise<void>;
}

/**
 * Appends whole lines, so a secret split across two chunks of output is still found.
 * a secret straddling a 64 KB line with no newline can show; no build prints those
 */
export function openLog(file: string, secrets: Record<string, string>): Log {
  const stream = createWriteStream(file, { flags: 'a', mode: 0o600 });
  const redact = redactor(secrets);
  const tail: string[] = [];
  let partial = '';
  const emit = (line: string) => {
    const clean = redact(line);
    stream.write(`${clean}\n`);
    tail.push(clean);
    if (tail.length > TAIL) tail.shift();
  };
  return {
    tail,
    write(text) {
      // A lone \r ends a line too: progress bars (curl's, say) show as they update.
      const lines = (partial + text).split(/\r\n|\r|\n/);
      partial = lines.pop() ?? '';
      for (const line of lines) emit(line);
      if (partial.length > LONGEST) {
        emit(partial);
        partial = '';
      }
    },
    async close() {
      if (partial) emit(partial);
      partial = '';
      await new Promise<void>((resolve) => stream.end(resolve));
    },
  };
}

/** The log from `offset`, at most `CHUNK` bytes; none when it doesn't exist yet. */
export async function readLog(file: string, offset: number): Promise<Buffer> {
  const handle = await open(file, 'r').catch(() => undefined);
  if (!handle) return Buffer.alloc(0);
  try {
    const { size } = await handle.stat();
    const length = Math.max(0, Math.min(CHUNK, size - offset));
    const bytes = Buffer.alloc(length);
    await handle.read(bytes, 0, length, offset);
    return bytes;
  } finally {
    await handle.close();
  }
}

/** A failed build's error lines: the last ones that say so, or else the last lines at all. */
export function errorLines(tail: readonly string[], count = 20): string[] {
  const errors = tail.filter((line) => /\berror\b|failed|fatal|❌/i.test(line));
  return (errors.length ? errors : tail.filter((line) => line.trim())).slice(-count);
}
