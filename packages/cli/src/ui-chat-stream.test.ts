import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { codexAdapter } from './commands/ui/chat/parse-codex.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import { type TurnResult, watchTurn } from './commands/ui/chat/stream.ts';

const sandbox = resolve('.ape/sw1b1-stream');
beforeAll(async () => {
  await mkdir(sandbox, { recursive: true });
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});

it.each(['close', 'error'] as const)(
  'keeps only the last 64 KB of stderr in memory before %s',
  async (end) => {
    const root = await mkdtemp(join(sandbox, 'product-'));
    const store = new ChatStore(root);
    const chat = store.create({ work: 'loop', page: 'plan' }, 'codex');
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    }) as unknown as ChildProcess;
    const ended = vi.fn<(result: TurnResult) => void>();
    watchTurn(child, codexAdapter(), chat, store, () => false, ended);
    const allocations = vi.spyOn(Buffer, 'concat');
    child.stderr?.emit('data', Buffer.from('discarded-prefix\n'));
    child.stderr?.emit('data', Buffer.alloc(3 * 64 * 1024, 'a'));
    child.stderr?.emit('data', Buffer.from('retained-suffix'));
    const retained = allocations.mock.results.at(-1)?.value as Buffer;
    expect(retained.byteLength).toBe(64 * 1024);
    expect(retained.buffer.byteLength).toBeLessThanOrEqual(64 * 1024);
    expect(retained.toString()).not.toContain('discarded-prefix');
    expect(ended).not.toHaveBeenCalled();
    const tail = end === 'error' ? 'retained-suffixspawn failure' : 'retained-suffix';
    child.emit(end, end === 'error' ? new Error('spawn failure') : 1);
    expect(ended).toHaveBeenCalledOnce();
    const error = ended.mock.calls[0]?.[0].error;
    expect(error).toBe('a'.repeat(64 * 1024 - tail.length) + tail);
  },
);

it.each(['plain', 'unicode'])('caps retained non-JSON stdout diagnostics (%s)', async (kind) => {
  const root = await mkdtemp(join(sandbox, 'stdout-'));
  const store = new ChatStore(root);
  const chat = store.create({ work: 'loop', page: 'plan' }, 'codex');
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  const ended = vi.fn<(result: TurnResult) => void>();
  watchTurn(child, codexAdapter(), chat, store, () => false, ended);
  child.stdout?.emit('data', Buffer.from('discarded-prefix\n'));
  for (let i = 0; i < 4; i++)
    child.stdout?.emit(
      'data',
      Buffer.from(`${(kind === 'plain' ? 'a' : '\u96ea').repeat(32 * 1024)}\n`),
    );
  child.stdout?.emit('data', Buffer.from('retained-suffix'));
  child.emit('close', 1);
  const result = ended.mock.calls[0]?.[0];
  for (const text of [result?.error, result?.detail]) {
    expect(Buffer.byteLength(text ?? '')).toBeLessThanOrEqual(64 * 1024);
    expect(text).not.toContain('discarded-prefix');
    expect(text?.endsWith('retained-suffix')).toBe(true);
    expect(text).not.toContain('\ufffd');
  }
});
