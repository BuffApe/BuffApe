// A studio with a fake Claude for the tests of the agent's private lines (ask, chose): each launch
// reads its own launch id from stdin, then replies as the test says. Never a live CLI.
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { expect, vi } from 'vitest';
import { ChatEngine } from '../commands/ui/chat/turn.ts';
import type { Start } from '../commands/ui/runner.ts';
import { product } from './autopilot-fixture.ts';
import { promptText } from './prompt-text.ts';

const chunk = (event: unknown) =>
  Buffer.from(`${JSON.stringify(event)}
`);
export const reply = (text: string, extra: Record<string, unknown> = {}) => ({
  type: 'assistant',
  parent_tool_use_id: null,
  message: { role: 'assistant', content: [{ type: 'text', text }] },
  ...extra,
});

export const done = { type: 'result', is_error: false, session_id: 'session-1' };

export type Turn = { events: (launch: string) => unknown[]; code?: number; hold?: boolean };

/** A studio with a fake Claude: each launch reads its own launch id from stdin, then replies. */
export function studio(turns: Turn[], level = 'auto') {
  const root = product(level);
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
