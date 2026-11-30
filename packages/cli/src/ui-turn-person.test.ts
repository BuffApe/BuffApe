import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import { type Viewer, viewerSchema } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { personForTurn } from './commands/ui/chat/person.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import type { TurnResult } from './commands/ui/chat/stream.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { promptText } from './test/prompt-text.ts';

const sandbox = resolve('.ape/u19-person');
mkdirSync(sandbox, { recursive: true });
const engines: ChatEngine[] = [];
const viewer = (): Viewer => ({
  name: 'Hosted sender',
  email: 'sender@example.test',
  role: 'hosted-reviewer',
  rights: ['build'],
});
type Completion = {
  closed: (run: Active, result: TurnResult, child: ChildProcess) => Promise<void>;
};
async function fixture() {
  const root = mkdtempSync(join(sandbox, 'product-'));
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  let prompt = '';
  child.stdin?.on('data', (chunk) => {
    prompt += chunk;
  });
  const engine = new ChatEngine(root, {
    start: () => child,
    detect: async () => [{ id: 'claude', state: 'ready' }],
  });
  engines.push(engine);
  const completed = vi.spyOn(engine as unknown as Completion, 'closed');
  const chat = await engine.create({ work: 'loop', page: 'brief' });
  return { engine, chat, child, completed, prompt: () => promptText(prompt) };
}
async function finish(run: Awaited<ReturnType<typeof fixture>>) {
  const recorded = readFileSync(new URL('./fixtures/chat/claude.jsonl', import.meta.url));
  run.child.stdout?.emit('data', recorded);
  run.child.emit('close', 0);
  await expect.poll(() => run.engine.get(run.chat.id)?.state).toBe('idle');
  expect(run.completed).toHaveBeenCalledOnce();
  return run.completed.mock.calls[0]?.[0];
}
afterEach(async () => {
  for (const engine of engines.splice(0)) await engine.shutdown();
  vi.restoreAllMocks();
});
afterAll(() => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  rmSync(sandbox, { recursive: true, force: true });
});

describe('the server-derived person follows a send to completion', () => {
  it.each([true, false])(
    'carries the exact rights and hosted=%s, without leaking them',
    async (hosted) => {
      const run = await fixture();
      const identity = { viewer: viewer() };
      expect(await run.engine.send(run.chat.id, 'Continue', [], false, { identity, hosted })).toBe(
        true,
      );
      const ended = await finish(run);
      expect(ended?.person).toEqual({ identity, hosted });
      expect(ended?.person?.identity.viewer.rights).not.toContain('approve:brand');
      for (const value of [identity.viewer.name, identity.viewer.email, identity.viewer.role]) {
        expect(run.prompt()).not.toContain(value);
        expect(JSON.stringify(run.engine.store.get(run.chat.id))).not.toContain(value);
      }
    },
  );

  it('snapshots the person and nested rights before the first await', async () => {
    const run = await fixture();
    const original = viewer();
    const sending = run.engine.send(run.chat.id, 'Continue', [], false, {
      identity: { viewer: original },
      hosted: true,
    });
    original.name = 'Another person';
    original.role = 'owner';
    if (original.rights !== 'all') original.rights.push('approve:brand');
    await sending;
    expect((await finish(run))?.person?.identity.viewer).toEqual(viewer());
  });

  it('does not inherit another turn’s person when the next send has no identity', async () => {
    const run = await fixture();
    await run.engine.send(run.chat.id, 'Continue', [], false, {
      identity: { viewer: viewer() },
      hosted: true,
    });
    await finish(run);
    run.completed.mockClear();
    await run.engine.send(run.chat.id, 'Continue again');
    expect((await finish(run))?.person).toBeUndefined();
  });
});

describe('the HTTP body cannot choose the acting person', () => {
  it.each([true, false])(
    'uses request identity and hosted=%s instead of body fields',
    async (hosted) => {
      const send = vi.fn(async () => true);
      const routes = chatRoutes({ send } as unknown as ChatEngine);
      const route = routes.find((entry) => entry.path === '/api/chats/:id/send');
      const identity = { viewer: viewer() };
      const request: UiRequest = {
        req: { headers: {} } as IncomingMessage,
        params: { id: 'test-chat' },
        identity,
        hosted,
        body: async () => ({
          text: 'Continue',
          identity: { viewer: { rights: 'all' } },
          hosted: !hosted,
        }),
      };
      expect((await route?.handle(request))?.status).toBe(202);
      expect(send).toHaveBeenCalledWith('test-chat', 'Continue', undefined, false, {
        identity,
        hosted,
      });
    },
  );

  it('keeps an absent server identity absent despite a body claiming to be the owner', async () => {
    const send = vi.fn(async () => true);
    const route = chatRoutes({ send } as unknown as ChatEngine).find(
      (entry) => entry.path === '/api/chats/:id/send',
    );
    await route?.handle({
      req: { headers: {} } as IncomingMessage,
      params: { id: 'test-chat' },
      hosted: true,
      body: async () => ({ text: 'Continue', identity: { viewer: { rights: 'all' } } }),
    });
    expect(send.mock.calls[0]).toEqual([
      'test-chat',
      'Continue',
      undefined,
      false,
      { identity: undefined, hosted: true },
    ]);
  });
});

it('preserves all rights for a known local server person without assuming one for unknown input', () => {
  const identity = { viewer: viewerSchema.parse({ ...viewer(), role: 'owner', rights: 'all' }) };
  expect(personForTurn({ identity, hosted: false })).toEqual({ identity, hosted: false });
  expect(personForTurn()).toBeUndefined();
  expect(personForTurn({ hosted: false })).toBeUndefined();
  expect(personForTurn({ identity })).toBeUndefined();
  expect(
    personForTurn({
      identity: { viewer: { ...viewer(), rights: ['unknown'] } as unknown as Viewer },
      hosted: true,
    }),
  ).toBeUndefined();
});
