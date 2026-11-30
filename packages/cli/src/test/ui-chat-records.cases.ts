import * as fs from 'node:fs';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { forgetUnprovenTurn, treeBusy } from '../commands/ui/chat/orphans.ts';
import * as facts from '../commands/ui/chat/process-facts.ts';
import { ChatStore, message } from '../commands/ui/chat/store.ts';
import { stopTree } from '../commands/ui/runner.ts';

const sandbox = resolve('.ape/u2-record-tests');
mkdirSync(sandbox, { recursive: true });
function stored() {
  const root = mkdtempSync(join(sandbox, 'product-'));
  const store = new ChatStore(root);
  const chat = store.create({ work: 'loop', page: 'plan' }, 'claude');
  chat.state = 'running';
  store.save(chat);
  const record = { pid: 801, started: 'old-agent', owner: { pid: 802, started: 'old-owner' } };
  store.recordProcess(chat.id, record);
  return { root, store, chat, record };
}
afterEach(() => vi.restoreAllMocks());
afterAll(() => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  rmSync(sandbox, { recursive: true, force: true });
});

it.each(['alive', 'unknown', 'gone'] as const)(
  'refreshes a cached PID mismatch before reporting %s',
  async (state) => {
    const record = { pid: 42, started: 'new' };
    const read = vi
      .fn()
      .mockResolvedValueOnce({ pid: 42, started: 'old' })
      .mockResolvedValue(state === 'alive' ? record : state === 'unknown' ? undefined : null);
    expect(await facts.processState(record, read)).toBe(state);
    expect(read.mock.calls).toEqual([[record], [record, true]]);
  },
  30000,
);

it('refreshes a cached absent PID before reporting gone', async () => {
  const record = { pid: 42, started: 'new' };
  const read = vi.fn().mockResolvedValueOnce(null).mockResolvedValue(record);
  expect(await facts.processState(record, read)).toBe('alive');
  expect(read).toHaveBeenLastCalledWith(record, true);
}, 30000);

it.each([false, true])(
  'preserves a replacement record during Stop, confirm=%s',
  async (confirm) => {
    const { store, chat, record } = stored();
    let finish = () => {};
    const waiting = new Promise<facts.Liveness>((done) => {
      finish = () => done('unknown');
    });
    vi.spyOn(facts, 'processState').mockReturnValue(waiting);
    const pending = forgetUnprovenTurn(store, chat.id, stopTree, confirm);
    const replacement = { ...record, started: 'new-agent' };
    store.recordProcess(chat.id, replacement);
    const current = store.get(chat.id) as Chat;
    message(current, 'you', 'A newer turn');
    store.save(current);
    finish();
    await pending;
    expect(store.process(chat.id)).toEqual(replacement);
    expect(store.get(chat.id)?.messages).toEqual(current.messages);
    expect(store.get(chat.id)?.state).toBe('running');
  },
  30000,
);

it('preserves a changed owner even when the recorded agent is unchanged', async () => {
  const { store, chat, record } = stored();
  vi.spyOn(facts, 'processState').mockImplementation(async () => {
    store.recordProcess(chat.id, { ...record, owner: { ...record.owner, started: 'replacement' } });
    return 'unknown';
  });
  await forgetUnprovenTurn(store, chat.id, stopTree, true);
  expect(store.process(chat.id)).toEqual({
    ...record,
    owner: { ...record.owner, started: 'replacement' },
  });
  expect(store.get(chat.id)?.state).toBe('running');
}, 30000);

it.each(['unknown', 'gone'] as const)(
  'keeps messages written during a %s Stop query',
  async (state) => {
    const { store, chat } = stored();
    vi.spyOn(facts, 'processState').mockImplementation(async () => {
      const latest = store.get(chat.id) as Chat;
      if (!latest.messages.length) {
        message(latest, 'you', 'A new message');
        store.save(latest);
      }
      return state;
    });
    await forgetUnprovenTurn(store, chat.id, stopTree, true);
    expect(store.get(chat.id)?.messages[0]?.text).toBe('A new message');
    expect(store.get(chat.id)?.state).toBe('failed');
    expect(store.process(chat.id)).toBeNull();
  },
  30000,
);

it('does not clear an unreadable record that becomes readable before confirmed removal', async () => {
  const { store, chat, record } = stored();
  vi.spyOn(store, 'process').mockReturnValueOnce('unreadable').mockReturnValueOnce('unreadable');
  await forgetUnprovenTurn(store, chat.id, stopTree, true);
  expect(store.process(chat.id)).toEqual(record);
  expect(store.get(chat.id)?.state).toBe('running');
}, 30000);

it('keeps damaged JSON held until eligible confirmed Stop, never signalling a PID', async () => {
  const { root, store, chat } = stored();
  writeFileSync(join(root, '.ape', 'chats', chat.id, 'process.json'), '{');
  const stop = vi.fn();
  expect(await treeBusy(store, root, root)).toBe(true);
  expect(await forgetUnprovenTurn(store, chat.id, stop)).toBe('confirm');
  expect(store.process(chat.id)).toBe('unreadable');
  await forgetUnprovenTurn(store, chat.id, stop, true);
  expect(store.process(chat.id)).toBeNull();
  expect(await treeBusy(store, root, root)).toBe(false);
  expect(stop).not.toHaveBeenCalled();
}, 30000);

it('uses a unique temporary file for each process write', () => {
  const { store, chat, record } = stored();
  const write = vi.mocked(fs.writeFileSync);
  write.mockClear();
  store.recordProcess(chat.id, record);
  store.recordProcess(chat.id, { ...record, started: 'second' });
  const names = write.mock.calls.map(([file]) => String(file));
  expect(names).toHaveLength(2);
  expect(new Set(names).size).toBe(2);
  expect(names.every((file) => /process\.[\da-f-]+\.tmp$/.test(file))).toBe(true);
  expect(store.process(chat.id)).toMatchObject({ started: 'second' });
});
