import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { waitForTurn } from './commands/turn.ts';
import type { ProcessIdentity, TurnProcess } from './commands/ui/chat/process-facts.ts';
import { t } from './commands/ui/chat/prompt.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import { lockedStudio, readLockedStudio } from './commands/ui/chat/studio-lock.ts';
import { liveTurnFact } from './commands/ui/chat/turn-owner.ts';

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const DEAD = 2_147_483_000; // beyond any pid: never a live process
const at = (s: number) => new Date(Date.UTC(2026, 10, 22, 9, 0, s)).toISOString();
const id = (pid: number): ProcessIdentity => ({ pid, started: '1' });
type Machine = { hostname: string; boot?: string; namespace?: string };
const here: Machine = { hostname: 'linux-box', boot: 'boot-1', namespace: 'ns-1' };

/** A running turn whose recorded studio and agent pids are absent on this machine. */
function orphan() {
  const root = mkdtempSync(join(tmpdir(), 'turn-machine-'));
  folders.push(root);
  const store = new ChatStore(root);
  const chat = store.create({ work: 'coding', page: 'work', change: 'C-001' }, 'claude');
  chat.messages.push({ from: 'you', text: 'Build it', at: at(0) });
  chat.state = 'running';
  store.saveRetry(chat);
  const record: TurnProcess = { ...id(DEAD + 1), owner: id(DEAD) };
  store.recordProcess(chat.id, record);
  return { root, store, chat };
}
const writeLock = (root: string, machine: Machine) => {
  mkdirSync(join(root, '.ape'), { recursive: true });
  writeFileSync(
    join(root, '.ape', 'studio.json'),
    JSON.stringify({ id: '6f0e5f0e-8a6b-4c5b-9a3e-0c1d2e3f4a5b', owner: id(7), machine }),
  );
};
/** This machine as a Linux box in one pid namespace: what a lock must match to be ours. */
const host = { platform: 'linux' as const, owner: async () => id(1), machine: () => here };
const thisMachine = async (root: string) => (await readLockedStudio(root, host)).machine;

it.each([
  ['a lock from another host', { hostname: 'the-windows-host' }],
  ['the same hostname on another boot', { ...here, boot: undefined }],
  ['the same hostname in another pid namespace', { ...here, namespace: 'ns-2' }],
])('never reads a record as stopped when it cannot prove the machine: %s', async (_name, lock) => {
  const { root, store, chat } = orphan();
  writeLock(root, lock);
  const fact = await liveTurnFact(store, root, chat, { machine: thisMachine });
  expect(fact).toMatchObject({ state: 'running', reason: t('chat.ownerUnknown') });
  expect(fact?.how).toBeUndefined();
  // The lock without a record is not provably ours either.
  expect(await lockedStudio(root, async () => 'gone', host)).toBe('unknown');
});

it('says running, with the reason, through ape turn wait for a lock from another host', async () => {
  const { root, chat } = orphan();
  writeLock(root, { hostname: 'the-windows-host' });
  const answer = await waitForTurn(root, chat.id, 0, { now: () => 0 });
  expect(answer).toMatchObject({ outcome: 'running', reason: t('chat.ownerUnknown') });
});

it('reads a record on this machine with both pids gone as interrupted, with a dead lock or none', async () => {
  const { root, store, chat } = orphan();
  expect((await liveTurnFact(store, root, chat, { machine: thisMachine }))?.how).toBe('failed');
  writeLock(root, here); // the studio's own lock, left by its crash
  expect((await liveTurnFact(store, root, chat, { machine: thisMachine }))?.how).toBe('failed');
});

it('reads a process record that is not a file as cannot check, never as stopped', async () => {
  const { root, store, chat } = orphan();
  const folder = join(root, '.ape', 'chats', chat.id);
  rmSync(join(folder, 'process.json'));
  mkdirSync(join(folder, 'process.json'));
  expect(store.process(chat.id)).toBeUndefined();
  const fact = await liveTurnFact(store, root, chat, { studio: async () => 'gone' });
  expect(fact).toMatchObject({ state: 'running', reason: t('chat.ownerUnknown') });
});
