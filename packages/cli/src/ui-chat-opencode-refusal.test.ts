import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterEach, expect, it, vi } from 'vitest';
import { opencodeAdapter } from './commands/ui/chat/parse-opencode.ts';
import type { ChatStore } from './commands/ui/chat/store.ts';
import { watchTurn } from './commands/ui/chat/stream.ts';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const denyRule =
  'The user has specified a rule which prevents you from using this specific tool call.';

/** The real OpenCode 1.19.6 line from a studio turn (ids shortened). */
const realDenial = {
  type: 'tool_use',
  timestamp: 1796909829460,
  sessionID: 'ses_x',
  part: {
    id: 'prt_x',
    sessionID: 'ses_x',
    messageID: 'msg_x',
    type: 'tool',
    tool: 'bash',
    callID: 'call_x',
    state: {
      status: 'error',
      input: { command: 'Get-ChildItem -Force' },
      error: `${denyRule} Here are some of the relevant rules [{"permission":"bash","pattern":"*","action":"deny"},{"permission":"bash","pattern":"gh release delete *","action":"deny"}]`,
      time: { start: 1796909829328, end: 1796909829459 },
    },
  },
};

function line(state: Record<string, unknown>) {
  return {
    type: 'tool_use',
    part: { callID: 'call-1', tool: 'bash', state: { input: { command: 'ls' }, ...state } },
  };
}

function toolOf(event: unknown) {
  const events = opencodeAdapter().parse(JSON.stringify(event));
  expect(events).toHaveLength(1);
  const tool = events[0];
  if (tool?.kind !== 'tool') throw new Error('expected a tool event');
  return tool;
}

function replay(events: unknown[]): Chat {
  const chat: Chat = {
    id: 'refusal',
    title: 'plan',
    work: 'loop',
    page: 'plan',
    agent: 'opencode',
    state: 'running',
    messages: [],
  };
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  const store = { raw: vi.fn(), checkpoint: vi.fn() } as unknown as ChatStore;
  watchTurn(child, opencodeAdapter(), chat, store, () => false, vi.fn(), resolve('.ape/ofix'));
  child.stdout?.emit('data', Buffer.from(events.map((e) => JSON.stringify(e)).join('\n')));
  child.emit('close', 0);
  return chat;
}

it('marks the real OpenCode 1.19.6 deny-rule line as refused in the chat', () => {
  vi.stubEnv('LC_ALL', 'en');
  expect(toolOf(realDenial)).toMatchObject({ id: 'call_x', refused: true });
  const chat = replay([realDenial]);
  const message = chat.messages[0];
  expect(message?.tool).toMatchObject({ verb: 'ran', refused: true });
  expect(message?.tool?.targets).toEqual(['Get-ChildItem -Force']);
  expect(message?.text).toContain('Not allowed');
  expect(message?.text).not.toBe('Ran Get-ChildItem -Force');
});

it('does not refuse an ordinary tool error', () => {
  const tool = toolOf(line({ status: 'error', error: 'File not found: C:\\toy\\missing.txt' }));
  expect(tool.refused).toBeUndefined();
});

it('does not refuse an error that quotes the deny sentence mid-string', () => {
  const tool = toolOf(line({ status: 'error', error: `Command failed: echo "${denyRule}"` }));
  expect(tool.refused).toBeUndefined();
});

it('keeps refusing a rejected ask', () => {
  const error = '  The user rejected permission to use this specific tool call.';
  expect(toolOf(line({ status: 'error', error })).refused).toBe(true);
});

it('leaves a completed tool unchanged', () => {
  const tool = toolOf(line({ status: 'completed', output: denyRule }));
  expect(tool.refused).toBeUndefined();
  expect(tool).toMatchObject({ kind: 'tool', id: 'call-1' });
});
