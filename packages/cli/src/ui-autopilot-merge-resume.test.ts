import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { defaultMergeTools, lockPath } from './commands/change-merge.ts';
import { mainCommitSync } from './commands/main-ref.ts';
import { hostGitSync } from './commands/safe-git.ts';
import { finishAutopilot } from './commands/ui/autopilot.ts';
import * as merge from './commands/ui/autopilot-merge.ts';
import { readAutoChoices } from './commands/ui/autopilot-records.ts';
import { endTurn } from './commands/ui/chat/recorded-turn.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import { mergeHoldPath, waitForMergeHold, writeMergeHold } from './commands/ui/merge-hold.ts';
import { clearProducts, put } from './test/autopilot-fixture.ts';
import { fixtureHost, mergeFixture } from './test/merge-authority-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

afterAll(clearProducts);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const change = 'C-001';
const main = (root: string) => mainCommitSync((args) => hostGitSync(root, args));

async function parked() {
  const fixture = mergeFixture();
  const { root, tree } = fixture;
  const file = mergeHoldPath(root);
  assert(file);
  await writeMergeHold(file, true);
  const store = new ChatStore(root);
  const chat = store.create({ page: 'work', work: 'coding', change }, 'claude');
  endTurn(chat, Date.now(), 0, false);
  store.save(chat);
  const host = vi.fn(fixtureHost(root));
  const park = vi.fn<(resume: () => Promise<void>) => void>();
  const check = vi.spyOn(defaultMergeTools, 'check').mockImplementation(fixture.check);
  await finishAutopilot(
    root,
    {
      chat,
      tree,
      contained: false,
      stopped: false,
      fallback: false,
      images: [],
      person: fixture.person(host),
    },
    store,
    park,
  );
  expect(park).toHaveBeenCalledOnce();
  expect(host).not.toHaveBeenCalled();
  return { ...fixture, file, chat, host, park, check };
}

it.each([
  ['en', '---\ndefault: claude\nwork: {}\nlevel: guide\n---\n', 'Autopilot needs your OK:'],
  ['es', 'invalid settings', 'El piloto automático necesita tu OK:'],
])('stops a parked merge when the current level disallows it (%s)', async (locale, draft, line) => {
  vi.stubEnv('LC_ALL', locale);
  const attempt = vi.spyOn(merge, 'automaticMerge');
  const f = await parked();
  put(f.root, 'plan/agents.md', draft);
  const before = f.chat.messages.length;
  await writeMergeHold(f.file, false);
  await f.park.mock.calls[0]?.[0]();
  expect(attempt).toHaveBeenCalledOnce();
  expect(f.park).toHaveBeenCalledOnce();
  expect(f.chat.messages.slice(before).map(({ text }) => text)).toEqual([
    expect.stringContaining(line),
  ]);
  expect(f.check).not.toHaveBeenCalled();
  expect(main(f.root)).toBe(f.base);
  expect(readAutoChoices(f.root)).toEqual([]);
});

it.each(['renewed', 'unreadable'])('ends a parked merge when the hold is %s', async (state) => {
  vi.stubEnv('LC_ALL', 'en');
  const f = await parked();
  await writeMergeHold(f.file, false);
  if (state === 'renewed') await writeMergeHold(f.file, true);
  else {
    writeFileSync(f.file, 'bad\n');
    await expect(waitForMergeHold(f.root, AbortSignal.timeout(5_000), () => false)).resolves.toBe(
      true,
    );
  }
  const before = f.chat.messages.length;
  await f.park.mock.calls[0]?.[0]();
  expect(f.park).toHaveBeenCalledOnce();
  expect(f.chat.messages.slice(before).map(({ text }) => text)).toEqual([
    expect.stringContaining('Autopilot needs your OK:'),
  ]);
  expect(f.check).not.toHaveBeenCalled();
  expect(main(f.root)).toBe(f.base);
});

it('retries a busy resumed merge only once before asking for OK', async () => {
  vi.stubEnv('LC_ALL', 'en');
  const f = await parked();
  writeFileSync(await lockPath(f.root), 'C-002\n');
  await writeMergeHold(f.file, false);
  const before = f.chat.messages.length;
  await f.park.mock.calls[0]?.[0]();
  expect(f.park).toHaveBeenCalledTimes(2);
  expect(f.chat.messages).toHaveLength(before);
  await f.park.mock.calls[1]?.[0]();
  expect(f.park).toHaveBeenCalledTimes(2);
  expect(f.chat.messages.slice(before).map(({ text }) => text)).toEqual([
    expect.stringContaining('Autopilot needs your OK:'),
  ]);
  expect(f.check).not.toHaveBeenCalled();
  expect(main(f.root)).toBe(f.base);
  expect(readAutoChoices(f.root)).toEqual([]);
});
