import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
  type PrototypeScenesReply,
  prototypeScenesReplySchema,
} from '@buffcore/contracts/workbench';
import { stopTree } from './runner.ts';

export const SCENES_TIMEOUT = 5000;
export const SCENES_OUTPUT_LIMIT = 128 * 1024;

/** Each studio owns one in-flight read; only concurrent calls share it. */
export function prototypeSceneReader(root: string) {
  let pending: Promise<PrototypeScenesReply> | undefined;
  return () => {
    pending ??= read(root)
      .catch((): PrototypeScenesReply => ({ ok: false, reason: 'failed' }))
      .finally(() => {
        pending = undefined;
      });
    return pending;
  };
}

async function read(root: string): Promise<PrototypeScenesReply> {
  const file = join(root, 'prototype/scenes.ts');
  if (!existsSync(file)) return { ok: false, reason: 'none' };
  const source = import.meta.url.endsWith('.ts');
  const script = new URL(
    source ? './prototype-scenes-child.ts' : './prototype-scenes-child.js',
    import.meta.url,
  );
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) =>
        ['PATH', 'SYSTEMROOT'].includes(key.toUpperCase()),
      ),
    ),
    TSX_DISABLE_CACHE: '1',
  };
  const child = spawn(
    process.execPath,
    [...(source ? ['--import', import.meta.resolve('tsx/esm')] : []), fileURLToPath(script), file],
    {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    },
  );
  return collect(child);
}

function collect(child: ChildProcess): Promise<PrototypeScenesReply> {
  return new Promise((resolve) => {
    let bytes = 0;
    const metadata: Buffer[] = [];
    let failure: 'timeout' | 'failed' | undefined;
    const stop = (reason: 'timeout' | 'failed') => {
      failure ??= reason;
      stopTree(child, true, true);
      for (const stream of child.stdio) (stream as Readable | null)?.destroy();
    };
    const timer = setTimeout(() => stop('timeout'), SCENES_TIMEOUT);
    for (const [index, stream] of child.stdio.entries()) {
      if (!stream || index === 0) continue;
      (stream as Readable)
        .on('data', (chunk: Buffer) => {
          if (failure) return;
          bytes += chunk.length;
          if (bytes > SCENES_OUTPUT_LIMIT) return stop('failed');
          if (index === 3) metadata.push(chunk);
        })
        .on('error', () => stop('failed'));
    }
    child.on('error', () => {
      failure ??= 'failed';
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (failure || code !== 0) return resolve({ ok: false, reason: failure ?? 'failed' });
      try {
        resolve(
          prototypeScenesReplySchema.parse(JSON.parse(Buffer.concat(metadata).toString('utf8'))),
        );
      } catch {
        resolve({ ok: false, reason: 'failed' });
      }
    });
  });
}
