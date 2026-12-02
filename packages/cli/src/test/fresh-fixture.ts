// The fake agent the fresh-turn tests drive: a child that answers what a test replays, never a
// live CLI; and the chats and answers those tests use.
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { Chat } from '@buffcore/contracts/workbench';
import { vi } from 'vitest';
import type { Start } from '../commands/ui/runner.ts';

export interface Launch {
  args: string[];
  cwd: string;
  input: string;
  child: ChildProcess;
}

/** The fake agent: a child that answers what the test replays, never a live CLI. */
export function fakeAgent() {
  const launches: Launch[] = [];
  const start: Start = vi.fn((spec, cwd) => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      pid: 4242,
      exitCode: null,
      kill: vi.fn(),
    }) as unknown as ChildProcess;
    const launch = { args: spec.args, cwd, input: '', child };
    child.stdin?.on('data', (chunk: Buffer) => {
      launch.input += chunk.toString();
    });
    launches.push(launch);
    return child;
  });
  return { start, launches };
}

const result = (text: string) =>
  [
    JSON.stringify({ type: 'system', subtype: 'init', session_id: 'fresh-session' }),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } }),
    JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: text }),
  ].join('\n');

/** The agent answers and its process closes; the store is written on the next ticks. */
export async function answer(launch: Launch | undefined, text: string, code = 0) {
  launch?.child.stdout?.emit('data', Buffer.from(result(text)));
  launch?.child.emit('close', code);
  await new Promise((done) => setTimeout(done, 10));
}

export function planningChat(page = 'journeys', wrote = ['plan/journeys.md']): Chat {
  const at = new Date().toISOString();
  return {
    id: 'chat-1',
    title: page,
    page,
    work: 'planning',
    agent: 'claude',
    session: 'the-steps-own-session',
    state: 'idle',
    messages: [
      {
        from: 'you',
        text: 'Write the journeys',
        at,
        turn: {
          agent: 'claude',
          started: true,
          model: { requested: 'opus', used: null, source: 'fixed' },
          effort: { requested: 'auto', used: null, source: 'auto' },
        },
      },
      ...wrote.map((file) => ({
        from: 'agent' as const,
        text: `Edit ${file}`,
        at,
        tool: { verb: 'write' as const, targets: [file] },
      })),
    ],
  };
}

/** A reply in the ape-critique skill's report shape. */
export const CRITIQUE = [
  '# Critique · Product · abc1234',
  '',
  '## Scores',
  'Total · 45/70',
  '',
  '## Keep',
  '- The rhythm.',
  '',
  '## Fix',
  '- **P0** The contrast.',
].join('\n');
