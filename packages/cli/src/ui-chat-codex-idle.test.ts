import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { codexAdapter } from './commands/ui/chat/parse-codex.ts';
import { watchRecordedTurn } from './commands/ui/chat/recorded-turn.ts';
import { ChatStore } from './commands/ui/chat/store.ts';

const TEN_MINUTES = 600_000;
const THIRTY_SECONDS = 30_000;
const parent = realpathSync.native(tmpdir());
let root: string;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('LC_ALL', 'en');
  root = mkdtempSync(join(parent, 'codex-idle-'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  if (root.startsWith(join(parent, 'codex-idle-')))
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
});

async function start() {
  const store = new ChatStore(root);
  const chat = store.create({ work: 'coding', page: 'work', change: 'C-001' }, 'codex');
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    exitCode: null,
    signalCode: null,
  }) as unknown as ChildProcess;
  const stop = vi.fn(() => child.emit('close', null, 'SIGKILL'));
  const ended = vi.fn(async () => {});
  await watchRecordedTurn(child, codexAdapter(), chat, store, () => false, ended, stop, root);
  const send = (event: object) =>
    child.stdout?.emit('data', Buffer.from(`${JSON.stringify(event)}\n`));
  return {
    child,
    stop,
    ended,
    send,
    texts: () => store.get(chat.id)?.messages.map(({ text }) => text),
  };
}

it.each([false, true])(
  'fails a silent Codex turn after its last progress (output=%s)',
  async (progress) => {
    const { child, ended, send, stop, texts } = await start();
    if (progress) {
      vi.advanceTimersByTime(TEN_MINUTES - 1);
      send({ type: 'thread.started', thread_id: 'fixture' });
    }
    vi.advanceTimersByTime(TEN_MINUTES - 1);
    expect(stop).not.toHaveBeenCalled();
    child.stderr?.emit('data', Buffer.from('repeated startup warning'));
    vi.advanceTimersByTime(1);
    expect(stop).toHaveBeenCalledExactlyOnceWith(child, true, true);
    expect(ended).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ idle: true, done: false, failed: true, signedOut: false }),
    );
    expect(texts()?.at(-1)).toContain('Codex was still waiting to start after 10 minutes');
    vi.advanceTimersByTime(TEN_MINUTES);
    expect(stop).toHaveBeenCalledOnce();
  },
);

const item = { type: 'command_execution', id: 'command', command: 'pnpm ape prototype snapshot' };

it('keeps a long command alive while it writes artifacts without streaming Codex output', async () => {
  const { child, send, stop } = await start();
  send({ type: 'item.started', item });
  const report = join(root, 'report.json');
  for (const done of [1, 2, 3]) {
    writeFileSync(report, JSON.stringify({ done }));
    await vi.advanceTimersByTimeAsync(TEN_MINUTES / 2);
  }
  expect(JSON.parse(readFileSync(report, 'utf8'))).toEqual({ done: 3 });
  expect(stop).not.toHaveBeenCalled();
  send({ type: 'item.completed', item: { ...item, status: 'completed' } });
  child.emit('close', 0, null);
});

it('permanently clears the startup cutoff on the first command request', async () => {
  const { child, send, stop } = await start();
  vi.advanceTimersByTime(TEN_MINUTES - 1);
  expect(vi.getTimerCount()).toBe(1);
  send({ type: 'item.started', item });
  expect(vi.getTimerCount()).toBe(0);
  send({ type: 'item.updated', item: { ...item, status: 'in_progress', aggregated_output: '' } });
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(TEN_MINUTES * 2);
  expect(stop).not.toHaveBeenCalled();
  child.emit('close', 0, null);
});

it.skipIf(process.platform !== 'win32').each(['waiting', 'command completed', 'turn completed'])(
  'shows the Windows sandbox notice only while startup is pending (%s)',
  async (state) => {
    const { child, send, stop, texts } = await start();
    const notice = 'Waiting for Codex. The Windows sandbox may still be preparing.';
    send({ type: 'thread.started', thread_id: 'fixture' });
    send({ type: 'turn.started' });
    const item = { type: 'command_execution', id: 'command', command: 'git status --short' };
    send({ type: 'item.started', item });
    if (state === 'command completed')
      send({ type: 'item.completed', item: { ...item, status: 'completed' } });
    if (state === 'turn completed') send({ type: 'turn.completed' });
    const count = state === 'waiting' ? 1 : 0;
    vi.advanceTimersByTime(THIRTY_SECONDS - 1);
    expect(texts()).not.toContain(notice);
    vi.advanceTimersByTime(1);
    expect(texts()?.filter((text) => text === notice)).toHaveLength(count);
    expect(stop).not.toHaveBeenCalled();
    child.emit('close', 0, null);
    vi.advanceTimersByTime(TEN_MINUTES);
    expect(stop).not.toHaveBeenCalled();
    expect(texts()?.filter((text) => text === notice)).toHaveLength(count);
  },
);
