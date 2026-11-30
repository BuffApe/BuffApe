import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { writeAgentsFile } from './commands/agents-file.ts';
import * as processModule from './commands/ui/chat/process-facts.ts';
import { t } from './commands/ui/chat/prompt.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import { turnFact } from './commands/ui/chat/turn-fact.ts';
import { initFixtureGit } from './test/fixture-git.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const sandbox = resolve('.ape/ij-retry-start');
beforeAll(async () => {
  await mkdir(sandbox, { recursive: true });
  initFixtureGit(sandbox);
});
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});

const waitFor = (check: () => void) => vi.waitFor(check, { timeout: 20_000 });
const fakeChild = () =>
  Object.assign(new EventEmitter(), {
    pid: 42,
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;

/** A studio whose every agent start cannot be identified (the platform's facts are unknown). */
async function unidentified() {
  vi.spyOn(processModule, 'processFacts').mockResolvedValue(undefined);
  const root = await mkdtemp(join(sandbox, 'product-'));
  await writeAgentsFile(root, { default: 'claude', work: {}, level: 'guide' });
  const children: ChildProcess[] = [];
  const engine = new ChatEngine(root, {
    start: () => {
      const child = fakeChild();
      children.push(child);
      return child;
    },
    stop: vi.fn(),
    detect: async () => [{ id: 'claude', state: 'ready' }],
  });
  const chat = await engine.create({ work: 'loop', page: 'plan' });
  await engine.send(chat.id, 'Write the plan.');
  const saved = () => engine.store.get(chat.id) as Chat;
  const closeLatest = async (count: number) => {
    await waitFor(() => expect(children).toHaveLength(count));
    const child = children[count - 1] as ChildProcess;
    await waitFor(() => expect(child.listenerCount('close')).toBeGreaterThan(0));
    await waitFor(() =>
      expect(saved().messages.filter((m) => m.text === t('chat.processUnknown'))).toHaveLength(
        count,
      ),
    );
    child.emit('close', 1);
  };
  return { children, saved, closeLatest, engine };
}

it('runs a turn that died before the agent started once more, and a second failure stays failed', async () => {
  const f = await unidentified();
  await f.closeLatest(1);
  await waitFor(() => expect(f.children).toHaveLength(2));
  expect(f.saved().messages.filter((m) => m.retry)).toHaveLength(1);
  expect(f.saved().state).toBe('running');
  await f.closeLatest(2);
  await waitFor(() => expect(f.saved().state).toBe('failed'));
  expect(f.children).toHaveLength(2);
  expect(f.saved().messages.filter((m) => m.retry)).toHaveLength(1);
  expect(turnFact(f.saved())).toMatchObject({ how: 'failed', startedAgent: false, retried: true });
});

it('never runs a turn again once the agent produced output', async () => {
  const f = await unidentified();
  await waitFor(() => expect(f.children).toHaveLength(1));
  const child = f.children[0] as ChildProcess;
  await waitFor(() => expect(child.listenerCount('close')).toBeGreaterThan(0));
  child.stdout?.emit(
    'data',
    Buffer.from(
      `${JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'I changed a file.' }] } })}\n`,
    ),
  );
  await waitFor(() =>
    expect(f.saved().messages.some((m) => m.text === 'I changed a file.')).toBe(true),
  );
  await f.closeLatest(1);
  await waitFor(() => expect(f.saved().state).toBe('failed'));
  expect(f.children).toHaveLength(1);
  expect(f.saved().messages.some((m) => m.retry)).toBe(false);
  expect(turnFact(f.saved())).toMatchObject({ how: 'failed', startedAgent: true });
});
