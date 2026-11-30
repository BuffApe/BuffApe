import { spawn } from 'node:child_process';
import type { Readable } from 'node:stream';
import { hiddenSettings } from '../ui/command-environment.ts';
import { Redactor, redactOutput } from '../ui/redacted-stream.ts';

const TAIL_LIMIT = 8 * 1024;

function captureTail(stream: Readable | null, hidden: readonly string[]): () => string {
  let tail = '';
  const redactor = new Redactor(hidden);
  stream?.on('data', (chunk: Buffer) => {
    tail = (tail + redactor.write(chunk)).slice(-TAIL_LIMIT);
  });
  return () => (tail + redactor.end()).slice(-TAIL_LIMIT).trim();
}

/** Drain quiet startup output even when a build writes more than a process buffer can hold. */
export async function runComposeUp(
  args: string[],
  quiet: boolean,
  fallback: string,
): Promise<void> {
  const child = spawn('docker', args, { stdio: quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit' });
  const hidden = hiddenSettings({}, process.env);
  const stdout = captureTail(child.stdout, hidden);
  const stderr = captureTail(child.stderr, hidden);
  let launchError = '';
  const code = await new Promise<number | null>((resolve) => {
    child.once('error', (error) => {
      launchError = redactOutput(error.message, hidden).text;
    });
    child.once('close', resolve);
  });
  if (code === 0) return;
  const detail = [stdout(), stderr(), launchError].filter(Boolean).join('\n');
  throw new Error(detail || fallback);
}
