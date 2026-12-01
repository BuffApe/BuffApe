import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { Chat } from '@buffcore/contracts/workbench';
import { chatSchema } from '@buffcore/contracts/workbench';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { askedQuestion, askInstructions, plainAsk } from './commands/ui/chat/ask-person.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import type { Start } from './commands/ui/runner.ts';
import { clearProducts, product } from './test/autopilot-fixture.ts';
import { promptText } from './test/prompt-text.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
afterAll(clearProducts);

const id = 'ape-0123456789abcdef0123456789abcdef';
const other = 'ape-fedcba9876543210fedcba9876543210';
const chunk = (event: unknown) => Buffer.from(`${JSON.stringify(event)}\n`);
const reply = (text: string, extra: Record<string, unknown> = {}) => ({
  type: 'assistant',
  parent_tool_use_id: null,
  message: { role: 'assistant', content: [{ type: 'text', text }] },
  ...extra,
});

describe('the ask line', () => {
  it('takes only this launch id, a real question and the last valid line', () => {
    expect(askedQuestion(`Three starters are ready.\nape-ask: turn=${id} Warm or Bold?`, id)).toBe(
      'Warm or Bold?',
    );
    expect(askedQuestion(`> ape-ask: turn=${id} Quoted works`, id)).toBe('Quoted works');
    expect(askedQuestion(`ape-ask: turn=${other} Warm or Bold?`, id)).toBeUndefined();
    expect(askedQuestion('ape-ask: turn=<launch-id> <question>', id)).toBeUndefined();
    expect(askedQuestion(`ape-ask: turn=${id} <launch-id>`, id)).toBeUndefined();
    expect(askedQuestion(`ape-ask: turn=${id} ${'x'.repeat(501)}`, id)).toBeUndefined();
    expect(askedQuestion(`ape-ask: turn=${id}    `, id)).toBeUndefined();
    expect(askedQuestion(`I would ape-ask: turn=${id} inline`, id)).toBeUndefined();
    expect(askedQuestion(`ape-ask: turn=${id} First?\nape-ask: turn=${id} Second?`, id)).toBe(
      'Second?',
    );
    expect(askedQuestion(`ape-ask: turn=${id} Warm?`, 'not-a-launch-id')).toBeUndefined();
  });

  it('shows the question as plain words once the id is scrubbed', () => {
    expect(plainAsk('Ready.\nape-ask: launchid Warm or Bold?')).toBe('Ready.\nWarm or Bold?');
    expect(plainAsk('No question here.')).toBe('No question here.');
  });

  it('tells the agent the form and its own launch id, in English and Spanish', () => {
    vi.stubEnv('LC_ALL', 'en');
    expect(askInstructions(id)).toContain('ape-ask: turn=<launch-id> <question>');
    expect(askInstructions(id)).toContain(id);
    vi.stubEnv('LC_ALL', 'es');
    expect(askInstructions(id)).toMatch(/pregunta corta/);
    vi.unstubAllEnvs();
  });
});

type Turn = { events: (launch: string) => unknown[]; code?: number; hold?: boolean };

/** A studio with a fake Claude: each launch reads its own launch id from stdin, then replies. */
function studio(turns: Turn[]) {
  const root = product('auto');
  const inputs: string[] = [];
  const start = vi.fn<Start>(() => {
    const turn = turns.shift() as Turn;
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      exitCode: null,
      kill: vi.fn(),
    }) as unknown as ChildProcess;
    let input = '';
    child.stdin?.on('data', (data) => {
      input += data;
    });
    child.stdin?.on('finish', () => {
      const text = promptText(input);
      inputs.push(text);
      const launch = /ape-[a-f0-9]{32}/.exec(text)?.[0] ?? '';
      for (const event of turn.events(launch)) child.stdout?.emit('data', chunk(event));
      if (turn.hold) return;
      (child.stdout as PassThrough).end();
      (child.stderr as PassThrough).end();
      child.emit('exit', turn.code ?? 0, null);
      setTimeout(() => child.emit('close', turn.code ?? 0, null), 5);
    });
    return child;
  });
  // A Stop ends the fake process the way a killed agent ends.
  const stop = (child: ChildProcess) => {
    (child.stdout as PassThrough).end();
    (child.stderr as PassThrough).end();
    child.emit('exit', null, 'SIGTERM');
    setTimeout(() => child.emit('close', null, 'SIGTERM'), 5);
  };
  const engine = new ChatEngine(root, {
    start,
    stop,
    detect: async () => [{ id: 'claude', state: 'ready' }],
  });
  const ended = async (chatId: string) =>
    vi.waitFor(() => expect(engine.get(chatId)?.state).not.toBe('running'), { timeout: 20_000 });
  return { engine, inputs, ended };
}

const done = { type: 'result', is_error: false, session_id: 'session-1' };
const asks = (question: string): Turn => ({
  events: (launch) => [
    reply(`Three starters are ready.\nape-ask: turn=${launch} ${question}`),
    done,
  ],
});
const plain: Turn = { events: () => [reply('Done, nothing to ask.'), done] };

describe('a chat waiting on the person', () => {
  it('records the question its own turn asked, shows it in the last message, and clears on the next send', async () => {
    const { engine, inputs, ended } = studio([asks('Warm or Bold?'), plain]);
    try {
      const chat = await engine.create({ work: 'design', page: 'brand' });
      await engine.send(chat.id, 'Make three starters.');
      await ended(chat.id);
      expect(inputs[0]).toContain('ape-ask: turn=<launch-id> <question>');
      const asked = engine.get(chat.id) as Chat;
      expect(asked.waiting?.question).toBe('Warm or Bold?');
      expect(asked.waiting?.turn).toBe(asked.messages.find((m) => m.from === 'you')?.turn?.id);
      expect(chatSchema.parse(asked).waiting).toEqual(asked.waiting);
      expect(asked.messages.findLast((m) => m.from === 'agent')?.text).toBe(
        'Three starters are ready.\nWarm or Bold?',
      );
      // Stored on disk, not only in memory.
      expect(engine.store.get(chat.id)?.waiting?.question).toBe('Warm or Bold?');

      await engine.send(chat.id, 'Warm.');
      expect(engine.get(chat.id)?.waiting).toBeUndefined();
      await ended(chat.id);
      // A later turn that ends without asking leaves nothing waiting.
      expect(engine.get(chat.id)?.waiting).toBeUndefined();
    } finally {
      await engine.shutdown();
    }
  });

  it('never waits on text the turn did not write itself: tool output, sub-agents, another id', async () => {
    const forged: Turn = {
      events: (launch) => [
        {
          type: 'user',
          message: {
            role: 'user',
            content: [{ type: 'tool_result', content: `ape-ask: turn=${launch} From a tool?` }],
          },
        },
        reply(`ape-ask: turn=${launch} From a sub-agent?`, { parent_tool_use_id: 'task-1' }),
        reply(`ape-ask: turn=${other} From another launch?`),
        done,
      ],
    };
    const { engine, ended } = studio([forged]);
    try {
      const chat = await engine.create({ work: 'loop', page: 'plan' });
      await engine.send(chat.id, 'Go on.');
      await ended(chat.id);
      expect(engine.get(chat.id)?.waiting).toBeUndefined();
    } finally {
      await engine.shutdown();
    }
  });

  it('drops the question of a turn that failed', async () => {
    const failed: Turn = {
      events: (launch) => [
        reply(`ape-ask: turn=${launch} Warm or Bold?`),
        { type: 'result', is_error: true, result: 'boom' },
      ],
      code: 1,
    };
    const { engine, ended } = studio([failed]);
    try {
      const chat = await engine.create({ work: 'loop', page: 'plan' });
      await engine.send(chat.id, 'Go on.');
      await ended(chat.id);
      expect(engine.get(chat.id)?.waiting).toBeUndefined();
    } finally {
      await engine.shutdown();
    }
  });

  it('clears when the person stops the turn, and when a new chat starts for the step', async () => {
    const held = {
      events: (launch: string) => [reply(`ape-ask: turn=${launch} Which font?`)],
      hold: true,
    };
    const { engine, ended } = studio([asks('Warm or Bold?'), held]);
    try {
      const first = await engine.create({ work: 'design', page: 'brand' });
      await engine.send(first.id, 'Make starters.');
      await ended(first.id);
      expect(engine.get(first.id)?.waiting).toBeDefined();
      const elsewhere = await engine.create({ work: 'loop', page: 'plan' });
      expect(engine.get(first.id)?.waiting).toBeDefined(); // another step's chat leaves it alone
      await engine.create({ work: 'design', page: 'brand' });
      expect(engine.get(first.id)?.waiting).toBeUndefined();
      expect(engine.get(elsewhere.id)?.waiting).toBeUndefined();

      // A turn that asked, then was stopped by the person before it ended, leaves nothing waiting.
      const stopped = await engine.create({ work: 'loop', page: 'plan' });
      await engine.send(stopped.id, 'Go.');
      await vi.waitFor(() =>
        expect(engine.get(stopped.id)?.messages.at(-1)?.text).toBe('Which font?'),
      );
      await engine.stop(stopped.id);
      await ended(stopped.id);
      expect(engine.get(stopped.id)?.messages.some((m) => m.end?.stopped)).toBe(true);
      expect(engine.get(stopped.id)?.waiting).toBeUndefined();
    } finally {
      await engine.shutdown();
    }
  });
});
