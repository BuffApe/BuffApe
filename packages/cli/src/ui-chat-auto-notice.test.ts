import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import type { Chat, Level } from '@buffcore/contracts/workbench';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { claudeAdapter } from './commands/ui/chat/parse-claude.ts';
import type { ChatStore } from './commands/ui/chat/store.ts';
import { watchTurn } from './commands/ui/chat/stream.ts';
import type { TurnGuard } from './commands/ui/chat/turn-guard.ts';

mkdirSync('.ape', { recursive: true });
const root = realpathSync(mkdtempSync(resolve('.ape/auto-notice-')));
afterAll(() => {
  if (!root.startsWith(`${resolve('.ape')}${sep}auto-notice-`)) throw new Error('Unexpected');
  rmSync(root, { recursive: true, force: true });
});

const LINE = 'Auto mode isn’t available for this model; the agent will ask instead.';
const init = (permissionMode: string) => ({
  type: 'system',
  subtype: 'init',
  model: 'claude-test',
  permissionMode,
});

/** One recorded launch: the arguments built for this level, then the CLI's lines replayed. */
function replay(level: Level, neverAsk: boolean, lines: unknown[], work: Chat['work'] = 'design') {
  const adapter = claudeAdapter();
  const guard = { level, neverAsk, allowed: [], args: new Set(), close: () => {} } as TurnGuard;
  adapter.buildArgs({ work, folder: root, root, guard });
  const chat = {
    id: 'n',
    work,
    agent: 'claude',
    state: 'running',
    messages: [],
  } as unknown as Chat;
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  const store = { raw: vi.fn(), checkpoint: vi.fn() } as unknown as ChatStore;
  watchTurn(child, adapter, chat, store, () => false, vi.fn(), root);
  child.stdout?.emit('data', Buffer.from(`${lines.map((l) => JSON.stringify(l)).join('\n')}\n`));
  return { chat, store };
}

describe('Auto mode that falls back on an unsupported model', () => {
  it('says so once, in one plain line, when the CLI starts in another mode', () => {
    const { chat, store } = replay('auto', false, [init('default'), init('default')]);
    expect(chat.messages.map(({ from, text }) => ({ from, text }))).toEqual([
      { from: 'system', text: LINE },
    ]);
    expect(store.checkpoint).toHaveBeenCalled();
  });

  it('says it for planning on Autopilot too', () => {
    const { chat } = replay('auto', false, [init('default')], 'loop');
    expect(chat.messages.map(({ text }) => text)).toEqual([LINE]);
  });

  const quiet: [string, Level, boolean, string][] = [
    ['Auto runs as asked', 'auto', false, 'auto'],
    ['Never ask asked for bypass', 'auto', true, 'default'],
    ['a lower level asked for acceptEdits', 'guide', false, 'default'],
    ['Review asked for acceptEdits', 'review', false, 'acceptEdits'],
  ];
  it.each(quiet)('stays quiet when %s', (_, level, never, mode) => {
    expect(replay(level, never, [init(mode)]).chat.messages).toEqual([]);
  });
});
