import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { newLaunchId } from './commands/ui/chat/launch-ids.ts';
import { composePrompt } from './commands/ui/chat/prompt.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import type { Runner } from './commands/ui/runner.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioState } from './commands/ui/studio-state.ts';
import { whoResult } from './commands/who.ts';
import { choiceEngine } from './test/choice-engine.ts';

const proof = 'ape-c0ffee12deadbeef0123456789abcdef';
vi.mock('node:crypto', async (original) => ({
  ...(await original<typeof import('node:crypto')>()),
  randomBytes: vi.fn(() => Buffer.from('c0ffee12deadbeef0123456789abcdef', 'hex')),
}));

const sandbox = resolve('.ape/m14b-private-choice');
beforeAll(() => mkdir(sandbox, { recursive: true }));
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});

async function readStudio(root: string) {
  const stack = new Stack(
    root,
    { app: 'http://localhost:7702', admin: 'http://localhost:7701', api: 'http://localhost:7700' },
    undefined,
    async () => false,
  );
  return studioState(
    root,
    {
      product: 'Fixture',
      stack,
      runner: { all: () => ({}) } as Runner,
      plan: () => ({ seeds: [], changes: [], prototypeHome: false }),
    },
    async () => [{ id: 'codex', state: 'ready', version: '0.167.0' }],
  )();
}

it('censuses record/state builders: recognition precedes scrubbing every stored reply', async () => {
  const f = await choiceEngine(sandbox, {
    model: { design: 'auto', tests: 'gpt-6.1-sol' },
    effort: { design: 'auto' },
  });
  try {
    vi.mocked(randomBytes).mockImplementationOnce(() =>
      Buffer.from('abcdef1234567890abcdef1234567890', 'hex'),
    );
    const previousProof = newLaunchId();
    expect(previousProof).not.toBe(proof);
    const checksum = '0123456789abcdef0123456789abcdef';
    await f.engine.send(f.chat.id, `Check ${checksum}`);
    expect(randomBytes).toHaveBeenCalledWith(16);
    expect(f.launchId()).toBe(proof);
    const live = f.engine.get(f.chat.id);
    expect(live?.messages[0]?.turn?.id).not.toBe(proof);
    const emit = (value: unknown) =>
      f.children.at(-1)?.stdout?.emit('data', Buffer.from(`${JSON.stringify(value)}\n`));
    emit({ type: 'item.started', item: { type: 'command_execution', command: `echo ${proof}` } });
    emit({ type: 'error', message: `Diagnostic x${proof}y` });
    const embedded = `x${previousProof}y x${proof}y`;
    f.text(embedded);
    emit({ type: 'error', message: embedded });
    const census = {
      live,
      all: f.engine.all(),
      disk: new ChatStore(f.root).all(),
      state: await readStudio(f.root),
      who: await whoResult(undefined, f.root, async () => []),
      launch: f.start.mock.calls,
    };
    expect(JSON.stringify(census)).not.toContain(proof);
    expect(JSON.stringify(census)).not.toContain(previousProof);
    expect(
      await readFile(join(f.root, '.ape/chats', f.chat.id, 'chat.json'), 'utf8'),
    ).not.toContain(proof);
    expect(
      await readFile(join(f.root, '.ape/chats', f.chat.id, 'events.jsonl'), 'utf8'),
    ).not.toContain(proof);

    const reply = `ape-choice: turn=${proof} model=gpt-6.1-sol effort=high`;
    f.text(reply);
    await f.done();
    const saved = new ChatStore(f.root).get(f.chat.id);
    if (!saved) throw new Error('missing chat');
    expect(saved?.messages.findLast((m) => m.from === 'agent')?.text).toBe(
      reply.replace(`turn=${proof}`, 'launchid'),
    );
    expect(saved?.messages[0]?.turn?.model).toMatchObject({ used: 'gpt-6.1-sol', source: 'auto' });
    const withoutReply = saved?.messages.map((m) => ({
      ...m,
      text: m.from === 'agent' ? '' : m.text,
    }));
    expect(JSON.stringify(withoutReply)).not.toContain(proof);
    expect(JSON.stringify(await readStudio(f.root))).not.toContain(proof);
    expect(
      await readFile(join(f.root, '.ape/chats', f.chat.id, 'events.jsonl'), 'utf8'),
    ).not.toContain(proof);
    expect(composePrompt(saved, f.root)).not.toContain(proof);
    expect(composePrompt(saved, f.root)).toContain(checksum);
  } finally {
    await f.close();
  }
});
