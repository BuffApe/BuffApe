import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterEach, expect, it, vi } from 'vitest';
import { waitForTurn } from './commands/turn.ts';
import {
  type ProcessIdentity,
  processState,
  type TurnProcess,
} from './commands/ui/chat/process-facts.ts';
import { t } from './commands/ui/chat/prompt.ts';
import { retryStart } from './commands/ui/chat/retry-start.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import { ChatStore, message } from './commands/ui/chat/store.ts';
import { lockedStudio } from './commands/ui/chat/studio-lock.ts';
import type { ChatEngine } from './commands/ui/chat/turn.ts';
import { turnFact } from './commands/ui/chat/turn-fact.ts';
import { liveTurnFact, type OwnerChecks, turnOwner } from './commands/ui/chat/turn-owner.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';

const folders: string[] = [];
const at = (s: number) => new Date(Date.UTC(2026, 10, 22, 9, 0, s)).toISOString();
const DEAD = 2_147_483_000; // beyond any pid: never a live process
const id = (pid: number, started = '1'): ProcessIdentity => ({ pid, started });
const record = (owner: ProcessIdentity, agent: ProcessIdentity): TurnProcess => ({
  ...agent,
  owner,
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.LC_ALL;
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function running(options: { agent?: boolean; process?: TurnProcess | 'garbage' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'turn-owner-'));
  folders.push(root);
  const store = new ChatStore(root);
  const chat = store.create({ work: 'coding', page: 'work', change: 'C-001' }, 'claude');
  chat.messages.push({ from: 'you', text: 'Build it', at: at(0) });
  if (options.agent !== false) chat.messages.push({ from: 'agent', text: 'Working', at: at(3) });
  chat.state = 'running';
  store.saveRetry(chat);
  if (options.process === 'garbage')
    writeFileSync(join(root, '.ape', 'chats', chat.id, 'process.json'), '{nope');
  else if (options.process) store.recordProcess(chat.id, options.process);
  return { root, store, chat };
}
/** Liveness by pid: the answers a fake process table gives. */
const table =
  (answers: Record<number, 'alive' | 'gone' | 'unknown'>): OwnerChecks['state'] =>
  async (identity) =>
    answers[identity.pid] ?? 'unknown';

it('reads a turn nothing holds exactly as the studio recovery will leave it', async () => {
  const { root, store, chat } = running({ process: record(id(1), id(2)) });
  const fact = await liveTurnFact(store, root, chat, { state: table({ 1: 'gone', 2: 'gone' }) });
  expect(fact).toEqual({
    state: 'ended',
    how: 'failed',
    reason: t('chat.interrupted'),
    lastMessage: 'Working',
    startedAt: at(0),
    startedAgent: true,
    retried: undefined,
  });
  // What recoverTurn's interrupted() writes: the failed state plus the interrupted sentence.
  const recovered: Chat = structuredClone(chat);
  recovered.state = 'failed';
  message(recovered, 'system', t('chat.interrupted'));
  expect(fact).toEqual(turnFact(recovered));
  const quiet = running({ agent: false, process: record(id(1), id(2)) });
  const noWork = await liveTurnFact(quiet.store, quiet.root, quiet.chat, {
    state: table({ 1: 'gone', 2: 'gone' }),
  });
  expect(noWork).toMatchObject({ how: 'failed', startedAgent: false });
});

it('asks about the agent only when the studio itself is not alive', async () => {
  const { root, store, chat } = running({ process: record(id(1), id(2)) });
  const state = vi.fn(async (identity: ProcessIdentity) => (identity.pid === 1 ? 'alive' : 'gone'));
  expect(await turnOwner(store, root, chat, { state: state as never })).toBe('alive');
  expect(state).toHaveBeenCalledTimes(1);
});

it('keeps a live studio, or a live agent, running (also an older instance that is alive)', async () => {
  const { root, store, chat } = running({ process: record(id(1), id(2)) });
  const plain = turnFact(chat);
  expect(plain?.state).toBe('running');
  for (const answers of [
    { 1: 'alive', 2: 'gone' }, // the studio that started it, still here (a new studio took over later)
    { 1: 'gone', 2: 'alive' }, // its studio died but the proven agent still runs
    { 1: 'alive', 2: 'unknown' },
  ] as const)
    expect(await liveTurnFact(store, root, chat, { state: table(answers) })).toEqual(plain);
});

it('compares the recorded instance, not the pid: a reused pid is a different (gone) studio', async () => {
  const { root, store, chat } = running({
    process: record(id(1, 'old-start'), id(2, 'old-agent')),
  });
  // Both pids are taken by other, newer processes: the recorded identities are not alive.
  const state: OwnerChecks['state'] = (identity) =>
    processState(identity, async () => ({ pid: identity.pid, started: 'new-start' }));
  expect(await turnOwner(store, root, chat, { state })).toBe('gone');
  expect((await liveTurnFact(store, root, chat, { state }))?.how).toBe('failed');
  // A turn recorded by the new instance (its own identity) is held by it.
  store.recordProcess(chat.id, record(id(1, 'new-start'), id(2, 'new-start')));
  expect(await turnOwner(store, root, chat, { state })).toBe('alive');
});

it('never reads unknown as stopped: it stays running and says it could not check', async () => {
  const cases: [string, TurnProcess | 'garbage' | undefined, OwnerChecks][] = [
    ['an unprovable owner', record(id(1), id(2)), { state: table({ 1: 'unknown', 2: 'gone' }) }],
    ['an unprovable agent', record(id(1), id(2)), { state: table({ 1: 'gone', 2: 'unknown' }) }],
    ['a failed query', record(id(1), id(2)), { state: async () => Promise.reject(new Error('x')) }],
    ['an unreadable record', 'garbage', { state: table({}) }],
    ['no record and an unknown studio', undefined, { studio: async () => 'unknown' }],
  ];
  for (const [, process, checks] of cases) {
    const { root, store, chat } = running({ process });
    const fact = await liveTurnFact(store, root, chat, checks);
    expect(fact).toMatchObject({ state: 'running', reason: t('chat.ownerUnknown') });
    expect(fact?.how).toBeUndefined();
  }
});

it('reads a turn with no process record by the studio that holds the lock', async () => {
  const { root, store, chat } = running();
  const plain = turnFact(chat);
  expect(await liveTurnFact(store, root, chat, { studio: async () => 'alive' })).toEqual(plain);
  expect(await liveTurnFact(store, root, chat, { studio: async () => 'gone' })).toMatchObject({
    state: 'ended',
    how: 'failed',
    reason: t('chat.interrupted'),
  });
});

it('finds the lock holder read-only: none, dead, alive, another machine, unreadable', async () => {
  const root = mkdtempSync(join(tmpdir(), 'turn-owner-lock-'));
  folders.push(root);
  // This machine, whatever platform runs the test: no boot id or pid namespace to compare.
  const host = {
    platform: 'win32' as const,
    owner: async () => id(1),
    machine: () => ({ hostname: hostname() }),
  };
  expect(await lockedStudio(root, undefined, host)).toBe('gone');
  mkdirSync(join(root, '.ape'));
  const file = join(root, '.ape', 'studio.json');
  const lock = (machine = hostname()) =>
    JSON.stringify({
      id: '6f0e5f0e-8a6b-4c5b-9a3e-0c1d2e3f4a5b',
      owner: id(7),
      machine: { hostname: machine },
    });
  writeFileSync(file, lock());
  expect(await lockedStudio(root, table({ 7: 'alive' }), host)).toBe('alive');
  expect(await lockedStudio(root, table({ 7: 'gone' }), host)).toBe('gone');
  writeFileSync(file, lock('another-machine'));
  expect(await lockedStudio(root, table({ 7: 'gone' }), host)).toBe('unknown');
  writeFileSync(file, '{nope');
  expect(await lockedStudio(root, undefined, host)).toBe('unknown');
  expect(readFileSync(file, 'utf8')).toBe('{nope'); // never replaced or removed
});

it('ape turn wait returns at once for an orphaned turn; a held one waits to its timeout', async () => {
  const kill = vi.spyOn(process, 'kill');
  const orphan = running({ process: record(id(DEAD), id(DEAD + 1)) });
  const sleep = vi.fn(async () => {});
  const answer = await waitForTurn(orphan.root, orphan.chat.id, 600_000, { sleep, now: () => 0 });
  expect(answer).toMatchObject({
    ok: false,
    outcome: 'failed',
    reason: t('chat.interrupted'),
    lastMessage: 'Working',
    startedAgent: true,
  });
  expect(sleep).not.toHaveBeenCalled();
  // The check proves absence with signal 0 only; nothing is ever signalled to stop.
  expect(kill.mock.calls.every(([, signal]) => signal === 0 || signal === undefined)).toBe(true);
  expect(kill.mock.calls.some(([, signal]) => signal === undefined)).toBe(false);

  const held = running({ process: record(id(process.pid, 'x'), id(DEAD)) });
  const state = vi.fn(async () => 'alive' as const);
  const now = [0, 0, 2000, 3000];
  const waited = await waitForTurn(held.root, held.chat.id, 1500, {
    sleep,
    now: () => now.shift() ?? 9999,
    intervalMs: 1000,
    checks: { state },
  });
  expect(waited.outcome).toBe('running');
});

it('writes nothing and signals nothing while reading an orphaned turn', async () => {
  const kill = vi.spyOn(process, 'kill');
  const { root, store, chat } = running({ process: record(id(DEAD), id(DEAD + 1)) });
  const file = (name: string) => join(root, '.ape', 'chats', chat.id, name);
  const before = [
    readFileSync(file('chat.json'), 'utf8'),
    readFileSync(file('process.json'), 'utf8'),
  ];
  expect((await liveTurnFact(store, root, chat))?.how).toBe('failed');
  expect([
    readFileSync(file('chat.json'), 'utf8'),
    readFileSync(file('process.json'), 'utf8'),
  ]).toEqual(before);
  expect(chat.messages.some((m) => m.retry)).toBe(false);
  expect(kill.mock.calls.every(([, signal]) => signal === 0)).toBe(true);
});

it('does not run an orphaned turn that started the agent again by itself', async () => {
  const { chat } = running({ process: record(id(1), id(2)) });
  chat.messages.push({ from: 'system', text: t('chat.processUnknown'), at: at(4) });
  const run = { chat, firstMessage: 1 } as unknown as Active;
  expect(retryStart(run)).toBe(false); // the agent spoke: only the person's Retry is a new send
  expect(chat.messages.some((m) => m.retry)).toBe(false);
});

it('says the reason in Spanish, and leaves an ended turn exactly as read', async () => {
  process.env.LC_ALL = 'es';
  const { root, store, chat } = running({ process: record(id(1), id(2)) });
  const fact = await liveTurnFact(store, root, chat, { state: table({ 1: 'gone', 2: 'gone' }) });
  expect(fact?.reason).toBe('El entorno de trabajo se detuvo antes de terminar este turno.');
  const unknown = await liveTurnFact(store, root, chat, { state: table({}) });
  expect(unknown?.reason).toBe('El estudio no puede comprobar si este turno sigue en curso.');
  const ended: Chat = {
    ...chat,
    state: 'idle',
    messages: [...chat.messages, { from: 'system', text: 'Ended', at: at(9), end: { seconds: 9 } }],
  };
  expect(await liveTurnFact(store, root, ended)).toEqual(turnFact(ended));
  expect(await liveTurnFact(store, root, { ...chat, state: 'idle', messages: [] })).toBeUndefined();
});

it('serves the interrupted fact from the chat routes for a turn whose studio and agent are gone', async () => {
  const { root, store, chat } = running({ process: record(id(DEAD), id(DEAD + 1)) });
  // A reading engine without the studio's own background recovery, which would rewrite the record.
  const active = new Map<string, unknown>();
  const engine = {
    store,
    root,
    active,
    get: (chatId: string) => store.get(chatId),
    all: () => store.all(),
  } as unknown as ChatEngine;
  const route = (path: string) =>
    chatRoutes(engine).find((r) => r.path === path && r.method === 'GET');
  // A second chat this studio is running while the first one is orphaned.
  const mine = store.create({ work: 'coding', page: 'work', change: 'C-002' }, 'claude');
  mine.messages.push({ from: 'you', text: 'Mine', at: at(0) });
  mine.state = 'running';
  store.saveRetry(mine);
  store.recordProcess(mine.id, record(id(DEAD + 2), id(DEAD + 3)));
  active.set('mine', { chat: mine });
  const all = await route('/api/chats')?.handle({ params: {} } as never);
  expect(all?.status).toBe(200);
  const listed = (all?.body ?? []) as { id: string; turn?: object }[];
  const byId = (want: string) => listed.find((item) => item.id === want);
  expect(byId(chat.id)?.turn).toMatchObject({ state: 'ended', how: 'failed' });
  expect(byId(mine.id)?.turn).toMatchObject({ state: 'running' });
  const one = await route('/api/chats/:id')?.handle({ params: { id: chat.id } } as never);
  const served = one?.body as Chat;
  expect(served.turn).toMatchObject({ state: 'ended', how: 'failed' });
  expect(served.state).toBe('running'); // the stored record is untouched
  // A turn this studio itself is running is held by it, whatever the lock file says.
  active.set('tree', { chat });
  const own = await route('/api/chats/:id')?.handle({ params: { id: chat.id } } as never);
  const ownServed = own?.body as Chat;
  expect(ownServed.turn).toMatchObject({ state: 'running' });
});
