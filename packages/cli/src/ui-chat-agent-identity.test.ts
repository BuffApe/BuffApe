import type { ChildProcess } from 'node:child_process';
import { expect, it } from 'vitest';
import { agentProcess } from './commands/ui/chat/agent-process.ts';
import { childFacts, type FactsHost } from './commands/ui/chat/process-facts.ts';
import { shellChild } from './commands/ui/chat/shims.ts';

const shell = { pid: 100, started: '1000' };
const kid = (pid: number, started = '2000') => ({ pid, started });

/** A Windows host whose PowerShell answers each query in turn, each taking `ms` of fake time. */
function windows(answers: { ms?: number; text?: unknown; fail?: { code?: number } }[]) {
  let at = 0;
  let queries = 0;
  const clock = {
    now: () => at,
    sleep: async (ms: number) => {
      at += ms;
    },
  };
  const host: FactsHost = {
    platform: 'win32',
    read: () => '',
    exec: async (_file, _args, _env, timeout = 5000) => {
      const answer = answers[Math.min(queries++, answers.length - 1)] as (typeof answers)[number];
      const ms = answer.ms ?? 300;
      at += Math.min(ms, timeout);
      if (ms > timeout) throw Object.assign(new Error('timed out'), { killed: true });
      if (answer.fail) throw Object.assign(new Error('exit'), answer.fail);
      return JSON.stringify(answer.text ?? []);
    },
  };
  return { host, clock, queries: () => queries };
}

it('waits out a PowerShell query that is slow under load instead of giving up at 3 s', async () => {
  const f = windows([{ ms: 4000, text: [kid(7)] }]);
  expect(await childFacts(shell, f.host, f.clock)).toEqual(kid(7));
});

it('tries a timed out or failed query again within the window', async () => {
  const f = windows([{ ms: 20_000 }, { fail: {} }, { text: [kid(7)] }]);
  expect(await childFacts(shell, f.host, f.clock)).toEqual(kid(7));
  expect(f.queries()).toBe(3);
});

it('waits for a short-lived helper beside the real child to go, then proves the real one', async () => {
  const f = windows([{ text: [kid(5), kid(7)] }, { text: [kid(5), kid(7)] }, { text: [kid(7)] }]);
  expect(await childFacts(shell, f.host, f.clock)).toEqual(kid(7));
});

it('never guesses: two children that stay, or none that appear, stay unidentified', async () => {
  const two = windows([{ text: [kid(5), kid(7)] }]);
  expect(await childFacts(shell, two.host, two.clock)).toBeUndefined();
  const none = windows([{ text: [] }]);
  expect(await childFacts(shell, none.host, none.clock)).toBeUndefined();
});

it('ignores a child born before the wrapper, and stops at once when the wrapper is gone', async () => {
  const old = windows([{ text: [kid(7, '999')] }]);
  expect(await childFacts(shell, old.host, old.clock)).toBeUndefined();
  const gone = windows([{ fail: { code: 3 } }]);
  expect(await childFacts(shell, gone.host, gone.clock)).toBeUndefined();
  expect(gone.queries()).toBe(1);
});

it('asks again for a wrapper that could not be read yet, then proves its child', async () => {
  const child = shellChild({ pid: 100 } as ChildProcess);
  const reads: (typeof shell | undefined)[] = [undefined, undefined, shell];
  const found = await agentProcess(child, {
    parent: async () => reads.shift(),
    children: async (wrapper) => (wrapper === shell ? kid(7) : undefined),
    sleep: async () => {},
  });
  expect(found).toEqual({ ...kid(7), shell });
  const never = await agentProcess(shellChild({ pid: 101 } as ChildProcess), {
    parent: async () => undefined,
    children: async () => kid(7),
    sleep: async () => {},
  });
  expect(never).toBeUndefined();
});

it('never takes a stranger that holds the pid after the wrapper exited', async () => {
  const stranger = { pid: 100, started: '5000' };
  const exited = shellChild({ pid: 100, exitCode: 1 } as ChildProcess);
  const reads: (typeof shell | undefined)[] = [undefined, stranger];
  const found = await agentProcess(exited, {
    parent: async () => reads.shift(),
    children: async () => kid(7),
    sleep: async () => {},
  });
  expect(found).toBeUndefined();
  const plain = { pid: 102, signalCode: 'SIGTERM' } as ChildProcess;
  expect(
    await agentProcess(plain, { parent: async () => stranger, children: async () => undefined }),
  ).toBeNull();
});
