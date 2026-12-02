import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { type Chat, chatSchema } from '@buffcore/contracts/workbench';
import { describe, expect, it, vi } from 'vitest';
import { crossedLimit, limitReason } from './commands/ui/chat/limits.ts';
import { claudeAdapter } from './commands/ui/chat/parse-claude.ts';
import { codexAdapter } from './commands/ui/chat/parse-codex.ts';
import { askPerson } from './commands/ui/chat/permission-ask.ts';
import type { ChatAdapter } from './commands/ui/chat/prompt.ts';
import type { ChatStore } from './commands/ui/chat/store.ts';
import { watchTurn } from './commands/ui/chat/stream.ts';

// A command a limit refuses reaches the chat as the limit's card: recorded on the call's line,
// never offered to the person to allow.
const folder = resolve('/work/product');
const fresh = (agent: Chat['agent'] = 'claude'): Chat => ({
  id: 'limit-card',
  title: 'prototype',
  work: 'design',
  page: 'prototype',
  agent,
  state: 'running',
  messages: [],
});
const claudeCall = (command: string, id = 'call-1') => ({
  type: 'assistant',
  message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] },
});

function replay(adapter: ChatAdapter, events: unknown[], chat: Chat) {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  const store = { raw: vi.fn(), checkpoint: vi.fn() } as unknown as ChatStore;
  watchTurn(child, adapter, chat, store, () => false, vi.fn(), folder);
  child.stdout?.emit('data', Buffer.from(events.map((event) => JSON.stringify(event)).join('\n')));
  child.emit('close', 0);
  return chat;
}

/** What Claude sends back for a call the limits hook refused: the hook's own sentence. */
const hookRefused = (command: string, id = 'call-1', text?: string) => {
  const limit = crossedLimit('Bash', { command }, folder);
  return {
    type: 'user',
    message: {
      content: [
        {
          type: 'tool_result',
          tool_use_id: id,
          is_error: true,
          content: text ?? limitReason(limit as NonNullable<typeof limit>),
        },
      ],
    },
  };
};

describe('the limit card in the chat', () => {
  it.each([
    ['npm publish --access public', 'publish'],
    ['sh -c "gh release new v1"', 'release'],
    ['git push origin main', 'push'],
    ['pnpm ape deploy', 'deploy'],
  ])('records `%s` once the hook refused it, as the %s limit', (command, limit) => {
    const chat = replay(claudeAdapter(), [claudeCall(command), hookRefused(command)], fresh());
    const line = chat.messages[0];
    expect(line?.tool).toEqual({ verb: 'ran', targets: [command], refused: true, limit });
    expect(line?.text).toContain(command);
    // The stored chat still reads as the contract says.
    expect(chatSchema.safeParse(chat).success).toBe(true);
  });

  it('shows no card for a call nobody refused: the command alone decides nothing', () => {
    const chat = replay(claudeAdapter(), [claudeCall('npm publish')], fresh());
    expect(chat.messages[0]?.tool).toEqual({ verb: 'ran', targets: ['npm publish'] });
  });

  it('reads the refusal in Spanish too, and marks it once when the result lists it again', () => {
    const spanish = hookRefused(
      'npm publish',
      'call-1',
      '`npm publish` no está permitido aquí: publicar un paquete queda en manos de una persona, desde su propia terminal.',
    );
    const chat = replay(
      claudeAdapter(),
      [
        claudeCall('npm publish'),
        spanish,
        {
          type: 'result',
          is_error: false,
          permission_denials: [
            { tool_use_id: 'call-1', tool_name: 'Bash', tool_input: { command: 'npm publish' } },
          ],
        },
      ],
      fresh(),
    );
    expect(chat.messages.filter((m) => m.tool?.limit)).toHaveLength(1);
    expect(chat.messages[0]?.tool?.reason).toBeUndefined();
  });

  it('leaves other failures, file tools and other agents without a card', () => {
    const failed = hookRefused('npm publish', 'call-1', 'npm ERR! 403 Forbidden');
    const read = {
      type: 'assistant',
      message: {
        content: [{ type: 'tool_use', id: 'call-2', name: 'Read', input: { file_path: 'a' } }],
      },
    };
    const chat = replay(
      claudeAdapter(),
      [claudeCall('npm publish'), failed, read, hookRefused('cat ~/.gnupg/key', 'call-2')],
      fresh(),
    );
    expect(chat.messages.map((m) => m.tool?.limit)).toEqual([undefined, undefined]);
    // Only Claude's turns run the limits hook; another agent's refusal is its own to report.
    const codex = replay(
      codexAdapter(),
      [
        {
          type: 'item.started',
          item: { id: 'c1', type: 'command_execution', command: 'npm publish' },
        },
      ],
      fresh('codex'),
    );
    expect(codex.messages[0]?.tool?.limit).toBeUndefined();
  });
});

describe('the permission card never offers a limit', () => {
  it('refuses at once with the limit named, and shows no card', async () => {
    const chat = fresh();
    const save = vi.fn();
    const answer = await askPerson(
      { chat, folder, allowed: [], save },
      { tool: 'Bash', input: { command: 'pnpm publish' } },
      new AbortController().signal,
    );
    expect(answer).toEqual({
      allow: false,
      message: expect.stringContaining('publishing a package'),
    });
    expect(chat.asking).toBeUndefined();
    expect(save).not.toHaveBeenCalled();
  });
});
