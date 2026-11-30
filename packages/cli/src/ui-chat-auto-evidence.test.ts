import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { choiceReporter, newTurnChoice, startedChoice } from './commands/ui/chat/auto-choice.ts';
import { claudeAdapter } from './commands/ui/chat/parse-claude.ts';
import { codexAdapter } from './commands/ui/chat/parse-codex.ts';
import { opencodeAdapter } from './commands/ui/chat/parse-opencode.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import { watchTurn } from './commands/ui/chat/stream.ts';
import { supportedChoices } from './commands/ui/chat/supported-choices.ts';

const sandbox = resolve('.ape/m14b-evidence');
beforeAll(() => mkdir(sandbox, { recursive: true }));
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { force: true, recursive: true });
});
const supported = supportedChoices('claude', '2.1.41', ['haiku', 'sonnet']);
const launchId = 'ape-0123456789abcdef0123456789abcdef';
const requested = { model: 'auto', effort: 'auto' } as const;
const shapes = [
  {
    id: 'claude',
    adapter: claudeAdapter,
    start: { type: 'system', subtype: 'init', session_id: 'resumed-session' },
    reply: (text: string) => ({
      type: 'assistant',
      session_id: 'resumed-session',
      parent_tool_use_id: null,
      message: { role: 'assistant', content: [{ type: 'text', text }] },
    }),
    tool: (text: string) => ({
      type: 'user',
      message: { role: 'user', content: [{ type: 'tool_result', content: text }] },
    }),
  },
  {
    id: 'codex',
    adapter: codexAdapter,
    start: { type: 'turn.started' },
    reply: (text: string) => ({ type: 'item.completed', item: { type: 'agent_message', text } }),
    tool: (text: string) => ({
      type: 'item.completed',
      item: { type: 'command_execution', output: text },
    }),
  },
  {
    id: 'opencode',
    adapter: opencodeAdapter,
    start: { type: 'step_start', sessionID: 'resumed-session' },
    reply: (text: string) => ({
      type: 'text',
      sessionID: 'resumed-session',
      part: { type: 'text', role: 'assistant', text },
    }),
    tool: (text: string) => ({
      type: 'tool_use',
      part: { type: 'tool', tool: 'Task', state: { output: text } },
    }),
  },
] as const;

it.each(shapes)(
  '$id native envelopes accept only this launch id in top-level assistant text',
  async (shape) => {
    const root = await mkdtemp(join(sandbox, 'stream-'));
    const store = new ChatStore(root);
    const chat = store.create({ work: 'design', page: 'brand' }, shape.id);
    chat.session = 'resumed-session';
    const record = newTurnChoice(shape.id, requested);
    startedChoice(record, requested, supported);
    const line = `ape-choice: turn=${launchId} model=haiku effort=high`;
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    }) as unknown as ChildProcess;
    watchTurn(
      child,
      shape.adapter(),
      chat,
      store,
      () => false,
      () => {},
      root,
      choiceReporter(record, supported, launchId),
    );
    const emit = (event: unknown) =>
      child.stdout?.emit('data', Buffer.from(`${JSON.stringify(event)}\n`));
    try {
      if (shape.id === 'codex') emit({ type: 'thread.started', thread_id: 'resumed-session' });
      emit(shape.reply(line.replace(launchId, 'previous-turn')));
      emit(shape.start);
      emit({ ...shape.reply(line), parent_tool_use_id: 'nested-agent' });
      emit({ ...shape.reply(line), role: 'user' });
      emit({ ...shape.reply(line), isReplay: true });
      emit({ ...shape.reply(line), is_replay: true });
      emit({
        ...shape.reply(line),
        session_id: 'other-session',
        sessionID: 'other-session',
        thread_id: 'other-session',
      });
      emit(shape.reply('ape-choice: model=haiku effort=high'));
      emit(shape.tool(line));
      emit({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: line }] } });
      emit({
        type: 'assistant',
        message: { role: 'user', content: [{ type: 'text', text: line }] },
      });
      emit({
        type: 'assistant',
        message: {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: line },
            { type: 'tool_use', name: 'Task', input: { text: line } },
          ],
        },
      });
      expect(record.model.source).toBe('unreported');
      expect(record.effort.source).toBe('unreported');
      expect(record.reports).toBeUndefined();
      emit(shape.reply(line));
      expect(record.model).toEqual({ requested: 'auto', used: 'haiku', source: 'auto' });
      expect(record.effort).toEqual({ requested: 'auto', used: 'high', source: 'auto' });
      expect(record.reports).toHaveLength(1);
      emit({ type: 'turn.completed' });
      emit(shape.reply(line));
      expect(record.reports).toHaveLength(1);
    } finally {
      child.emit('close', 0);
    }
  },
);

it('accepts a deliberate report in a fence and excludes thinking/tool content from the same reply', async () => {
  const root = await mkdtemp(join(sandbox, 'blocks-'));
  const store = new ChatStore(root);
  const chat = store.create({ work: 'design', page: 'brand' }, 'claude');
  const record = newTurnChoice('claude', requested);
  startedChoice(record, requested, supported);
  const line = `ape-choice: turn=${launchId} model=haiku effort=high`;
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  watchTurn(
    child,
    claudeAdapter(),
    chat,
    store,
    () => false,
    () => {},
    root,
    choiceReporter(record, supported, launchId),
  );
  const emit = (content: unknown[]) =>
    child.stdout?.emit(
      'data',
      Buffer.from(
        `${JSON.stringify({
          type: 'assistant',
          message: { role: 'assistant', content },
        })}\n`,
      ),
    );
  try {
    emit([
      { type: 'text', text: '```\n' },
      { type: 'text', text: line },
      { type: 'text', text: '\n```' },
    ]);
    expect(record.model.source).toBe('auto');
    emit([
      { type: 'text', text: line },
      { type: 'thinking', thinking: line.replace('haiku', 'sonnet') },
      { type: 'tool_result', content: line.replace('haiku', 'sonnet') },
    ]);
    expect(record.model.used).toBe('haiku');
  } finally {
    child.emit('close', 0);
  }
});

it('deduplicates completed Codex items, including identical text, without merging different items', async () => {
  const root = await mkdtemp(join(sandbox, 'codex-items-'));
  const store = new ChatStore(root);
  const chat = store.create({ work: 'design', page: 'brand' }, 'codex');
  const record = newTurnChoice('codex', requested);
  startedChoice(record, requested, supported);
  const line = `ape-choice: turn=${launchId} model=haiku effort=high`;
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  watchTurn(
    child,
    codexAdapter(),
    chat,
    store,
    () => false,
    () => {},
    root,
    choiceReporter(record, supported, launchId),
  );
  const emit = (id: string, text: string) =>
    child.stdout?.emit(
      'data',
      Buffer.from(
        `${JSON.stringify({
          type: 'item.completed',
          item: { id, type: 'agent_message', text },
        })}\n`,
      ),
    );
  try {
    emit('final-1', line);
    emit('final-1', line);
    emit('final-1', line.replace('high', 'low'));
    expect(record.reports).toEqual([{ model: 'haiku', effort: 'high' }]);
    emit('final-2', line);
    expect(record.reports).toHaveLength(2);
  } finally {
    child.emit('close', 0);
  }
});
