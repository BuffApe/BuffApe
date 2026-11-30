import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { ChatStore } from './commands/ui/chat/store.ts';
import type { Runner } from './commands/ui/runner.ts';
import type { Stack } from './commands/ui/stack.ts';
import { studioState } from './commands/ui/studio-state.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
let root: string | undefined;
afterEach(async () => {
  if (root?.startsWith(`${resolve('.ape')}${sep}live-`))
    await rm(root, { recursive: true, force: true });
  root = undefined;
});

it("serves a chat whose studio and agent are gone as interrupted, and one this studio holds as running, in the studio's state", async () => {
  await mkdir(resolve('.ape'), { recursive: true });
  root = await mkdtemp(join(resolve('.ape'), 'live-'));
  const store = new ChatStore(root);
  const chat = store.create({ work: 'coding', page: 'work', change: 'C-001' }, 'claude');
  const at = new Date(Date.UTC(2026, 10, 22, 9)).toISOString();
  chat.messages.push({ from: 'you', text: 'Build it', at });
  chat.state = 'running';
  store.saveRetry(chat);
  const dead = { pid: 2_147_483_000, started: '1' };
  store.recordProcess(chat.id, { ...dead, pid: dead.pid + 1, owner: dead });
  const mine = store.create({ work: 'coding', page: 'work', change: 'C-002' }, 'claude');
  mine.messages.push({ from: 'you', text: 'Mine', at });
  mine.state = 'running';
  store.saveRetry(mine);
  store.recordProcess(mine.id, {
    ...dead,
    pid: dead.pid + 3,
    owner: { ...dead, pid: dead.pid + 2 },
  });
  const state = await studioState(
    root,
    {
      product: 'Fixture',
      stack: {
        info: () => ({ state: 'stopped', app: '', api: '', admin: '' }),
      } as unknown as Stack,
      runner: { all: () => ({}) } as unknown as Runner,
      plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    },
    async () => [],
    (id) => id === mine.id,
  )();
  const turn = (want: string) => state.chats?.find((item) => item.id === want)?.turn;
  expect(turn(chat.id)).toMatchObject({ state: 'ended', how: 'failed' });
  // The studio's own run is never judged by a process query, whatever its record names.
  expect(turn(mine.id)).toMatchObject({ state: 'running' });
});
