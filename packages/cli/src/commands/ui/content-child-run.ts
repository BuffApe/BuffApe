// Runs one Content job (`content-child.ts`) in a fresh child, as the prototype's scenes are read
// (`prototype-scenes-read.ts`): Node's module cache never keeps a product's old code, and each
// child's database and Redis connections end with it. A child past its time, or one that says too
// much, is stopped with its whole tree.
import { type ChildProcess, spawn } from 'node:child_process';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { stopTree } from './runner.ts';

/** A read runs every check on development data, and the first one makes the starter drafts. */
export const CONTENT_TIMEOUT = 120_000;
export const CONTENT_OUTPUT_LIMIT = 32 * 1024 * 1024;

export type ContentJob = { job: 'read' } | { job: 'draft'; template: string };

export type ContentChildAnswer =
  | {
      ok: true;
      installed?: string[];
      adminUrl: string;
      content?: unknown;
      itemId?: string;
      path?: string;
    }
  | { ok: false; stage: 'open' | 'job' | 'none' | 'failed'; message?: string };

export interface ContentChildOptions {
  /** The module whose `openApp(root)` opens the product: the CLI's own unless a test gives one. */
  opener?: string;
  timeout?: number;
}

const source = import.meta.url.endsWith('.ts');
const own = (name: string) =>
  fileURLToPath(new URL(`${name}.${source ? 'ts' : 'js'}`, import.meta.url));

export function runContentChild(
  root: string,
  job: ContentJob,
  { opener = own('../../project'), timeout = CONTENT_TIMEOUT }: ContentChildOptions = {},
): Promise<ContentChildAnswer> {
  const args = [
    own('./content-child'),
    root,
    opener,
    job.job,
    job.job === 'draft' ? job.template : '',
  ];
  const child = spawn(
    process.execPath,
    [...(source ? ['--import', import.meta.resolve('tsx/esm')] : []), ...args],
    {
      cwd: root,
      env: { ...process.env, TSX_DISABLE_CACHE: '1' },
      stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    },
  );
  return collect(child, timeout);
}

function collect(child: ChildProcess, timeout: number): Promise<ContentChildAnswer> {
  return new Promise((resolve) => {
    let bytes = 0;
    let said = '';
    const answer: Buffer[] = [];
    let failure: string | undefined;
    const stop = (message: string) => {
      failure ??= message;
      stopTree(child, true, true);
      for (const stream of child.stdio) (stream as Readable | null)?.destroy();
    };
    const timer = setTimeout(
      () => stop(`The product didn't answer within ${timeout / 1000} seconds`),
      timeout,
    );
    for (const [index, stream] of child.stdio.entries()) {
      if (!stream || index === 0) continue;
      (stream as Readable)
        .on('data', (chunk: Buffer) => {
          if (failure) return;
          bytes += chunk.length;
          if (bytes > CONTENT_OUTPUT_LIMIT) return stop('The product answered too much');
          if (index === 3) answer.push(chunk);
          else said = `${said}${chunk}`.slice(-4000);
        })
        .on('error', (error) => stop(error.message));
    }
    child.on('error', (error) => {
      failure ??= error.message;
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const last = said.trim().split(/\r?\n/).at(-1);
      try {
        if (failure) throw new Error(failure);
        return resolve(JSON.parse(Buffer.concat(answer).toString('utf8')) as ContentChildAnswer);
      } catch (error) {
        const message =
          failure ?? last ?? (error instanceof Error ? error.message : `exit ${code}`);
        resolve({ ok: false, stage: 'failed', message });
      }
    });
  });
}
