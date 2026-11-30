import { spawn } from 'node:child_process';
import { finished } from 'node:stream/promises';
import type { commandEnvironment } from './command-environment.ts';
import { redactedStream } from './redacted-stream.ts';

/** The signals a killed check is told by, from `man 7 signal` numbers (Linux and macOS agree on these). */
const SIGNALS: Record<number, string> = {
  1: 'SIGHUP',
  2: 'SIGINT',
  6: 'SIGABRT',
  9: 'SIGKILL',
  11: 'SIGSEGV',
  15: 'SIGTERM',
};

/**
 * Node gives the signal when it killed the shell itself. When the shell outlives the kill (it ran
 * the command as a child), it exits 128+n instead, so a code naming a listed signal reads as that
 * signal: a shell reports a child killed by signal n as 128+n. (A command that itself exits 137 is
 * read as a kill too.)
 */
export function shellEnd(
  code: number | null,
  signal: string | null,
): { code: number | null; signal: string | null } {
  const named = code === null ? undefined : SIGNALS[code - 128];
  return signal || !named ? { code, signal } : { code: null, signal: named };
}

/**
 * No output cap: both pipes keep draining, with bounded redaction buffers and backpressure. The
 * answer is the exit code, and the signal that stopped it when one did (out of memory, a person).
 */
export async function shellCheck(
  command: string,
  root: string,
  scope: ReturnType<typeof commandEnvironment>,
  json: boolean,
  output?: (chunk: Buffer) => void,
): Promise<{ code: number | null; signal: string | null }> {
  const child = spawn(command, {
    cwd: root,
    shell: true,
    env: scope.environment,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const pipes = [child.stdout, child.stderr].map((source) => {
    const safe = redactedStream(scope.hidden);
    if (output) safe.on('data', output);
    source.pipe(safe).pipe(json ? process.stderr : process.stdout, { end: false });
    return finished(safe);
  });
  const status = await new Promise<{ code: number | null; signal: string | null }>((resolve) => {
    child.once('error', () => resolve({ code: null, signal: null }));
    child.once('close', (code, signal) => resolve(shellEnd(code, signal)));
  });
  await Promise.all(pipes);
  return status;
}
