import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { acpChat, agentLog, alive, product, setUp, tearDown } from './test/acp-engine-fixture.ts';

beforeAll(setUp);
afterAll(tearDown);

/** Waits for the card, then answers it. */
async function answer(chat: Awaited<ReturnType<typeof acpChat>>, with_: 'once' | 'deny') {
  await expect.poll(() => chat.run()?.asks?.asking, { timeout: 30_000, interval: 50 }).toBeTruthy();
  chat.run().asks?.asking?.answer(with_);
}

// Each turn is a real bridge and fake agent: a few seconds on a loaded Windows host.
describe('ACP turns through the studio engine', { timeout: 60_000 }, () => {
  it('runs a turn and shows its text', async () => {
    const root = await product();
    const chat = await acpChat(root, 'basic');
    await chat.send();
    await chat.ended();
    expect(chat.lines().join('\n')).toContain('Hello, world.');
    expect(chat.saved().state).toBe('idle');
  });

  it.each([
    ['once', true],
    ['deny', false],
  ] as const)('puts a call outside the rules on the card: %s', async (choice, edited) => {
    const root = await product();
    const chat = await acpChat(root, 'execute');
    await chat.send();
    await answer(chat, choice);
    await chat.ended();
    expect(existsSync(join(root, 'marker.txt'))).toBe(edited);
  });

  it('never puts a hidden path on the card: the bridge refuses it', async () => {
    const root = await product();
    writeFileSync(
      join(root, 'policy.json'),
      JSON.stringify({
        toolCall: {
          toolCallId: 'h1',
          title: 'Read',
          kind: 'read',
          rawInput: { file_path: '.ape/chats/secret.txt' },
        },
      }),
    );
    const chat = await acpChat(root, 'policy');
    await chat.send();
    // A card would wait half an hour: the turn ends without one, and nothing was allowed.
    await chat.ended();
    expect(chat.run()).toBeUndefined();
    expect(existsSync(join(root, 'marker.txt'))).toBe(false);
  });

  it('puts back a guarded file the turn changed, fails the turn and says so', async () => {
    const root = await product();
    const file = join(root, 'plan', 'agents.md');
    const committed = readFileSync(file, 'utf8');
    const chat = await acpChat(root, 'execute');
    await chat.send();
    await expect.poll(() => chat.run()?.asks?.asking, { timeout: 30_000 }).toBeTruthy();
    // While the turn runs, any write is the agent's.
    writeFileSync(file, committed.replace('level: guide', 'level: auto'));
    chat.run().asks?.asking?.answer('deny');
    await chat.ended();
    expect(readFileSync(file, 'utf8')).toBe(committed);
    expect(chat.saved().state).toBe('failed');
    expect(chat.lines().join('\n')).toContain('Undone after this turn: plan/agents.md');
  });

  it('resumes the session on the next turn', async () => {
    const root = await product();
    const chat = await acpChat(root, 'resume');
    await chat.send();
    await chat.ended();
    expect(chat.saved().session).toBe('fake-session');
    await chat.send('Again.');
    await chat.ended();
    const load = agentLog(root).find((entry) => entry.method === 'session/load');
    expect(load?.params.sessionId).toBe('fake-session');
  });

  it('shows a signed-out agent as signed out', async () => {
    const root = await product();
    const chat = await acpChat(root, 'authstatus');
    await chat.send();
    await chat.ended();
    expect(chat.saved().state).toBe('failed');
    expect(chat.lines().join('\n')).toContain('GitHub Copilot CLI is not signed in');
  });

  it('stops a turn and leaves no process', async () => {
    const root = await product();
    const chat = await acpChat(root, 'tree');
    await chat.send();
    const pids = join(root, 'pids.json');
    await expect.poll(() => existsSync(pids), { timeout: 30_000, interval: 50 }).toBe(true);
    const { agent, grandchild } = JSON.parse(readFileSync(pids, 'utf8'));
    const bridge = chat.run().child?.pid as number;
    await chat.engine.stop(chat.chat.id);
    await chat.ended();
    expect(chat.saved().state).toBe('idle');
    expect(agentLog(root).map((entry) => entry.method)).toContain('session/cancel');
    await expect
      .poll(() => [bridge, agent, grandchild].filter(alive), { timeout: 15_000 })
      .toEqual([]);
  });

  it.each([
    ['image', 1],
    ['noimage', 0],
  ] as const)('sends images only to an agent that takes them: %s', async (scenario, count) => {
    const root = await product();
    const chat = await acpChat(root, scenario);
    const png =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    await chat.send('Look.', [{ kind: 'image', type: 'image/png', data: png } as never]);
    await chat.ended();
    expect(chat.lines().join('\n')).toContain(`images:${count}`);
  });
});
