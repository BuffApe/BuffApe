// Record's re-derivation of the look, read where product code cannot reach Record itself: a fresh
// child (`record-look-child.ts`), run in the commit's clean copy, with only PATH and SYSTEMROOT, a
// deadline and an output cap, as the studio reads its scenes. Each Record starts its own child, so
// no earlier import is reused. On Windows the deadline stops the child's tree only while the child
// lives: a process its code started that outlives it is not stopped (Record still answers then).
import { spawn } from 'node:child_process';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { themeLoaders } from '../design/sources.ts';
import { stopTree } from '../ui/runner.ts';

export const LOOK_LIMITS = { timeoutMs: 60_000, maxOutputBytes: 1024 * 1024 };

const lookSchema = z.strictObject({
  design: z.string().max(128),
  data: z.string().regex(/^[a-f0-9]{64}$/),
  loaded: z.array(z.string().max(4096)).max(20_000),
  /** The commit's scene keys, when it has a `prototype/scenes.ts`. */
  scenes: z.array(z.string().max(512)).max(20_000).optional(),
});
/** The design hash, the sample data model's sha256, the files the child loaded for them and the scene keys. */
export type Look = z.infer<typeof lookSchema>;

/**
 * A test-only flag (APE_RECORD_LOOK_DEBUG=1, read only under Vitest or NODE_ENV=test): an unread
 * look then says why (the exit, the signal and the last 2 KB of the child's stderr). Never in
 * product output: without both, the child's stderr is not even read.
 */
export const lookDebug = () =>
  process.env.APE_RECORD_LOOK_DEBUG === '1' &&
  (process.env.VITEST === 'true' || process.env.NODE_ENV === 'test');

/**
 * What the checkout's theme and sample data give; when the child failed or ran late, why (empty
 * unless `lookDebug()`).
 */
export function deriveLook(root: string, limits = LOOK_LIMITS): Promise<Look | string> {
  const debug = lookDebug();
  const source = import.meta.url.endsWith('.ts');
  const script = new URL(`./record-look-child.${source ? 'ts' : 'js'}`, import.meta.url);
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) =>
        ['PATH', 'SYSTEMROOT'].includes(key.toUpperCase()),
      ),
    ),
    TSX_DISABLE_CACHE: '1',
  };
  const child = spawn(process.execPath, [...themeLoaders(), fileURLToPath(script), root], {
    cwd: root,
    env,
    stdio: ['ignore', 'ignore', debug ? 'pipe' : 'ignore', 'pipe'],
    windowsHide: true,
    detached: process.platform !== 'win32',
  });
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let failed = '';
    let stderr = Buffer.alloc(0);
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = Buffer.concat([stderr, chunk]).subarray(-2048);
    });
    const output = child.stdio[3] as Readable;
    const stop = () => {
      failed ||= 'stopped at the deadline or the output cap';
      stopTree(child, true, true);
      output.destroy();
    };
    const timer = setTimeout(stop, limits.timeoutMs);
    output
      .on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > limits.maxOutputBytes) stop();
        else chunks.push(chunk);
      })
      .on('error', stop);
    child.on('error', (error) => {
      failed ||= error.message;
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      const why = (more: string) =>
        debug ? `exit ${code}, signal ${signal}, ${more}; stderr: ${stderr.toString('utf8')}` : '';
      if (failed || code !== 0) return resolve(why(failed || 'failed'));
      try {
        resolve(lookSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
      } catch (error) {
        resolve(why(`unreadable output: ${String(error).slice(0, 500)}`));
      }
    });
  });
}
