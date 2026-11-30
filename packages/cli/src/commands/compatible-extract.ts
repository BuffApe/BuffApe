import { type ChildProcess, spawn } from 'node:child_process';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
  type ExtractedData,
  type ExtractedMessage,
  extractedData,
  manifestHash,
} from './compatible-data.ts';

export const EXTRACTION_LIMIT = 1024 * 1024;
export const EXTRACTION_TIMEOUT = 30_000;
export interface Extraction {
  exit: 'ok' | 'failed' | 'timeout';
  code: number | null;
  signal: string | null;
  sha256: string | null;
}
export interface Extracted {
  extraction: Extraction;
  data?: ExtractedData;
  invalidManifest?: boolean;
}

/** Only Node's startup paths. Never inherit NODE_OPTIONS, credentials or user configuration. */
function environment(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([key, value]) => value !== undefined && ['PATH', 'SYSTEMROOT'].includes(key.toUpperCase()),
    ),
  );
}

function decode(bytes: Buffer): ExtractedMessage | undefined {
  try {
    // Exactly one newline-terminated message, including no extra whitespace/messages.
    const lines = bytes.toString('utf8').split('\n');
    if (lines.length !== 2 || lines[1] !== '') return;
    const read = extractedData.safeParse(JSON.parse(lines[0] ?? ''));
    return read.success ? read.data : undefined;
  } catch {
    return;
  }
}

/** Dedicated bounded pipe: candidate stdout/stderr can never become CLI output. */
export interface ExtractionInput {
  catalogs: import('./compatible-catalog-plan.ts').CatalogPlan;
  key?: string;
  settings?: Readonly<Record<string, unknown>>;
}
export function extractCandidate(
  dir: string,
  entry: string,
  input: ExtractionInput,
): Promise<Extracted> {
  const source = import.meta.url.endsWith('.ts');
  const childFile = new URL(
    source ? './compatible-child.ts' : './compatible-child.js',
    import.meta.url,
  );
  const args = [
    ...(source ? ['--import', import.meta.resolve('tsx/esm')] : []),
    fileURLToPath(childFile),
    entry,
  ];
  const child = spawn(process.execPath, args, {
    cwd: dir,
    env: environment(),
    stdio: ['pipe', 'ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });
  // Configuration is data, never command text; stdin also avoids Windows' argument length limit.
  child.stdin?.on('error', () => {});
  child.stdin?.end(JSON.stringify(input));
  return collect(child);
}

interface Reading {
  bytes: Buffer;
  refused: boolean;
  timedOut: boolean;
}
function readPipe(child: ChildProcess, reading: Reading): void {
  const pipe = child.stdio[3] as Readable;
  pipe.on('data', (chunk: Buffer) => {
    if (reading.refused) return;
    if (reading.bytes.length + chunk.length > EXTRACTION_LIMIT) {
      reading.refused = true;
      child.kill('SIGKILL');
      pipe.destroy();
    } else reading.bytes = Buffer.concat([reading.bytes, chunk]);
  });
  pipe.on('error', () => {
    reading.refused = true;
    child.kill('SIGKILL');
  });
}
function collect(child: ChildProcess): Promise<Extracted> {
  return new Promise((resolve) => {
    const reading: Reading = { bytes: Buffer.alloc(0), refused: false, timedOut: false };
    const timer = setTimeout(() => {
      reading.timedOut = true;
      child.kill('SIGKILL');
      (child.stdio[3] as Readable).destroy();
    }, EXTRACTION_TIMEOUT);
    readPipe(child, reading);
    child.on('error', () => {
      reading.refused = true;
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      const message =
        !reading.refused && !reading.timedOut && code === 0 && !signal
          ? decode(reading.bytes)
          : undefined;
      const data = message?.manifest
        ? { manifest: message.manifest, catalogs: message.catalogs }
        : undefined;
      resolve({
        extraction: {
          exit: reading.timedOut ? 'timeout' : data ? 'ok' : 'failed',
          code,
          signal,
          sha256: data ? manifestHash(data.manifest) : null,
        },
        ...(data ? { data } : {}),
        ...(message?.manifest === null ? { invalidManifest: true } : {}),
      });
    });
  });
}
