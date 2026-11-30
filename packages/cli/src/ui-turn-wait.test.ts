import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterEach, expect, it, vi } from 'vitest';
import { TURN_EXIT, turnWait, waitForTurn } from './commands/turn.ts';
import { ChatStore } from './commands/ui/chat/store.ts';

const folders: string[] = [];
const at = (s: number) => new Date(Date.UTC(2026, 10, 22, 9, 0, s)).toISOString();
function product() {
  const root = mkdtempSync(join(tmpdir(), 'turn-wait-'));
  folders.push(root);
  return { root, store: new ChatStore(root) };
}
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
  process.exitCode = 0;
});

function turn(store: ChatStore, change: string | undefined, end: object | 'running', at0 = 0) {
  const chat = store.create(
    { work: 'coding', page: 'work', ...(change ? { change } : {}) },
    'claude',
  );
  chat.messages.push({ from: 'you', text: 'Build it', at: at(at0) });
  if (end === 'running') chat.state = 'running';
  else
    chat.messages.push(
      { from: 'agent', text: 'Here is the last thing I said.', at: at(at0 + 5) },
      { from: 'system', text: 'Ended', at: at(at0 + 9), end: { seconds: 9, ...end } },
    );
  store.saveRetry(chat);
  return chat;
}
/** A studio is alive and holds these turns (their records name no process of their own). */
const held = { checks: { studio: async () => 'alive' as const } };
const clock = () => {
  let t = 0;
  return {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms;
    },
  };
};

it.each([
  [{}, 'finished', 0],
  [{ failed: true }, 'failed', 1],
  [{ failed: true, stopped: true }, 'stopped', 3],
])('reports how a turn ended (%j) with its exit code', async (end, outcome, code) => {
  const { root, store } = product();
  const chat = turn(store, 'C-001', end);
  const answer = await turnWait(chat.id, { json: true }, clock(), root);
  expect(answer).toMatchObject({ outcome, chat: chat.id, change: 'C-001' });
  expect(answer.lastMessage).toBe('Here is the last thing I said.');
  expect(process.exitCode).toBe(code);
  expect(TURN_EXIT[outcome as keyof typeof TURN_EXIT]).toBe(code);
});

it('says still running at the timeout without waiting for real, and keeps polling until then', async () => {
  const { root, store } = product();
  const chat = turn(store, undefined, 'running');
  const sleeps: number[] = [];
  const c = clock();
  const answer = await waitForTurn(root, chat.id, 30_000, {
    ...c,
    ...held,
    sleep: async (ms) => {
      sleeps.push(ms);
      await c.sleep(ms);
    },
  });
  expect(answer).toMatchObject({ ok: false, outcome: 'running', startedAgent: false });
  expect(sleeps.length).toBeGreaterThan(5);
  expect(sleeps.every((ms) => ms <= 5000)).toBe(true);
  await turnWait(chat.id, { timeout: '0' }, { ...clock(), ...held }, root);
  expect(process.exitCode).toBe(4);
});

it('returns as soon as the record says the turn ended, and finds a change by its id', async () => {
  const { root, store } = product();
  const older = turn(store, 'C-002', {}, 0);
  const running = turn(store, 'C-002', 'running', 100);
  const c = clock();
  const answer = await waitForTurn(root, 'C-002', 60_000, {
    ...c,
    ...held,
    sleep: async (ms) => {
      const chat = store.get(running.id) as Chat;
      chat.state = 'failed';
      chat.messages.push({
        from: 'system',
        text: 'Ended',
        at: at(120),
        end: { seconds: 20, failed: true },
      });
      store.saveRetry(chat);
      await c.sleep(ms);
    },
  });
  expect(answer).toMatchObject({ outcome: 'failed', chat: running.id });
  expect(answer.chat).not.toBe(older.id);
});

it('cannot read what is not there, and prints no path', async () => {
  const { root } = product();
  const none = await waitForTurn(root, 'C-009', 1000, clock());
  expect(none).toMatchObject({ ok: false, outcome: 'unreadable' });
  expect((await turnWait('../outside', {}, clock(), root)).outcome).toBe('unreadable');
  expect(process.exitCode).toBe(2);
  const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const { root: other, store } = product();
  const chat = turn(store, 'C-003', { failed: true });
  await turnWait(chat.id, { json: true }, clock(), other);
  const printed = write.mock.calls.map(String).join('');
  write.mockRestore();
  expect(printed).not.toContain(other);
  expect(printed).not.toContain('.ape');
});

it('says the outcome in the person language, in words and never raw English keys', async () => {
  const { root, store } = product();
  const failed = turn(store, 'C-004', { failed: true });
  const running = turn(store, undefined, 'running');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    await turnWait(failed.id, {}, clock(), root);
    await turnWait(running.id, { timeout: '0' }, { ...clock(), ...held }, root);
    expect(log.mock.calls.map(String)).toEqual([
      'failed',
      'Here is the last thing I said.',
      'still running',
    ]);
    log.mockClear();
    const locale = vi
      .spyOn(Intl.NumberFormat.prototype, 'resolvedOptions')
      .mockReturnValue({ locale: 'es' } as Intl.ResolvedNumberFormatOptions);
    await turnWait(failed.id, {}, clock(), root);
    await turnWait('C-099', {}, clock(), root);
    locale.mockRestore();
    expect(log.mock.calls.map(String)).toEqual([
      'fallido',
      'Here is the last thing I said.',
      'No existe ese chat o cambio.',
    ]);
  } finally {
    log.mockRestore();
  }
});
