import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { type OutsideTopic, type Viewer, workbenchApi } from '@buffcore/contracts/workbench';
import { afterEach, expect, it, vi } from 'vitest';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import { Runner, type Start } from './commands/ui/runner.ts';
import { createUiServer, type HostOutside, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { promptText } from './test/prompt-text.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const roots: string[] = [];
const servers: Server[] = [];
const engines: ChatEngine[] = [];
const viewer: Viewer = {
  name: 'Signed-in reader',
  role: 'reader',
  rights: ['read:runs'],
  own: false,
};
const topic: OutsideTopic = {
  id: 'private-topic-92',
  title: 'Private tracker title 92',
  summary: 'Private tracker summary 92',
  state: 'new',
};
const source = 'Tracker source 92';

function options() {
  const root = mkdtempSync(join(tmpdir(), 'studio-outside-'));
  roots.push(root);
  return {
    root,
    product: 'Fixture',
    script: async () => '',
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: new Runner(root),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
}

async function studio(outside?: HostOutside, start?: Start) {
  const config = options();
  const engine = new ChatEngine(config.root, {
    ...(start ? { start } : {}),
    detect: async () => [{ id: 'claude', state: 'ready' }],
  });
  engines.push(engine);
  const server = createUiServer({
    ...config,
    outside,
    signIn: async ({ headers }) => {
      if (headers.authorization === 'none') return null;
      const who: Viewer =
        headers.authorization === 'limited'
          ? { ...viewer, rights: ['read:chats'] }
          : headers.authorization === 'own'
            ? { ...viewer, own: true, rights: 'all' }
            : viewer;
      return {
        viewer: who,
        subject: 'private seat subject',
        machine: { name: 'Seat', short: 'seat' },
      };
    },
    routes: [
      ...chatRoutes(engine),
      ...studioRoutes(config.root, async () => ({
        product: { name: 'Fixture', branch: 'main' },
        agents: { file: null, found: [] },
        stack: config.stack.info(),
        runs: {},
        seeds: [],
      })),
    ],
  });
  servers.push(server);
  const url = `http://127.0.0.1:${await listenLocal(server, 0)}`;
  const call = (path: string, init?: RequestInit) => fetch(`${url}${path}`, init);
  const read = () => call(workbenchApi.outside, { headers: { origin: url } });
  return { engine, url, call, read };
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  for (const engine of engines.splice(0)) await engine.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it('requires host sign-in and validates configured time and sources at creation', () => {
  const config = options();
  const issues = { source, read: async () => ({ topics: [] }) };
  expect(() => createUiServer({ ...config, outside: { issues } })).toThrow(/sign-in|anfitrión/i);
  const hosted = { ...config, signIn: async () => ({ viewer }) };
  for (const timeoutMs of [0, 30_001, 1.5, Number.NaN]) {
    expect(() => createUiServer({ ...hosted, outside: { issues, timeoutMs } })).toThrow();
  }
  for (const timeoutMs of [1, 30_000]) {
    expect(() => createUiServer({ ...hosted, outside: { issues, timeoutMs } })).not.toThrow();
  }
  for (const bad of ['x'.repeat(41), 'a\u202Eb', 'a\nb']) {
    expect(() =>
      createUiServer({ ...hosted, outside: { issues: { ...issues, source: bad } } }),
    ).toThrow();
  }
});

it.each([undefined, {}])(
  'omits the state key and returns no outside data with registration %j',
  async (outside) => {
    const f = await studio(outside);
    const state = await f.call('/api/studio');
    expect(state.status).toBe(200);
    expect(await state.json()).not.toHaveProperty('outside');
    expect((await f.read()).status).toBe(404);
  },
);

it('exposes only static source descriptors in state and leaves the tap reserved', async () => {
  const read = vi.fn(async () => ({ topics: [topic] }));
  const readChanges = vi.fn(async () => ({ changes: [] }));
  const answer = vi.fn(async () => ({ status: 'pending' as const }));
  const act = vi.fn(async () => ({ status: 'pending' as const }));
  const f = await studio({
    issues: { source, read, answer },
    changes: { source: 'Review', read: readChanges, act },
  });
  const state = await f.call('/api/studio', { headers: { authorization: 'limited' } });
  expect(state.status).toBe(200);
  expect((await state.json()).outside).toEqual({
    issues: { source },
    changes: { source: 'Review' },
    answers: true,
    merges: true,
  });
  expect(read).not.toHaveBeenCalled();
  expect(readChanges).not.toHaveBeenCalled();
  expect(
    (
      await f.call(workbenchApi.outsideAnswer, {
        method: 'POST',
        headers: { authorization: 'own', origin: f.url },
      })
    ).status,
  ).toBe(404);
  expect(answer).not.toHaveBeenCalled();
  expect(act).not.toHaveBeenCalled();
});

it('checks sign-in, the read right and same-origin proof before asking the host', async () => {
  const read = vi.fn(async () => ({ topics: [topic] }));
  const f = await studio({ issues: { source, read } });
  for (const [headers, status] of [
    [{ origin: f.url, authorization: 'none' }, 401],
    [{ origin: f.url, authorization: 'limited' }, 403],
    [{ 'sec-fetch-site': 'same-site' }, 403],
    [{ origin: 'https://another.example', 'sec-fetch-site': 'same-origin' }, 403],
    [{}, 403],
  ] as const) {
    expect((await f.call(workbenchApi.outside, { headers })).status).toBe(status);
  }
  expect(read).not.toHaveBeenCalled();
  expect(
    (await f.call(workbenchApi.outside, { headers: { 'sec-fetch-site': 'same-origin' } })).status,
  ).toBe(200);
  expect(read).toHaveBeenCalledTimes(1);
});

it('calls the hooks in parallel with only the verified viewer and signal on every read', async () => {
  const ready = Promise.withResolvers<{ topics: OutsideTopic[] }>();
  type Read = NonNullable<HostOutside['issues']>['read'];
  const readIssues = vi.fn<Read>(() => ready.promise);
  const readChanges = vi.fn<Read>(async () => {
    ready.resolve({ topics: [topic] });
    return { changes: [] };
  });
  const f = await studio({
    issues: { source, read: readIssues },
    changes: { source: 'Review', read: readChanges },
  });
  for (let attempt = 1; attempt <= 2; attempt++) {
    const response = await f.read();
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      issues: { source, state: 'ok', topics: [topic] },
      changes: { source: 'Review', state: 'ok', changes: [] },
    });
    for (const read of [readIssues, readChanges]) {
      expect(read).toHaveBeenCalledTimes(attempt);
      expect(read.mock.lastCall).toStrictEqual([{ viewer, signal: expect.any(AbortSignal) }]);
    }
  }
});

it.each([
  [
    'throws',
    () => {
      throw new Error('private tracker exception');
    },
  ],
  [
    'rejects',
    async () => {
      throw new Error('private tracker exception');
    },
  ],
  ['malformed', async () => ({ topics: [{ ...topic, token: 'private token' }] })],
  [
    'oversized',
    async () => ({
      topics: Array.from({ length: 50 }, (_, id) => ({
        ...topic,
        id: `t${id}`,
        link: `/${'漢'.repeat(2000)}`,
      })),
    }),
  ],
] as const)(
  'keeps a source that %s unknown without affecting the other source',
  async (_kind, read) => {
    const readIssues = vi.fn(read);
    const f = await studio({
      issues: { source, read: readIssues },
      changes: { source: 'Review', read: async () => ({ changes: [] }) },
    });
    expect(await (await f.read()).json()).toEqual({
      issues: { source, state: 'unknown' },
      changes: { source: 'Review', state: 'ok', changes: [] },
    });
    expect(readIssues).toHaveBeenCalledTimes(1);
  },
);

it('aborts a timed-out hook and ignores its late success without retrying', async () => {
  const late = Promise.withResolvers<{ topics: OutsideTopic[] }>();
  const read = vi.fn<NonNullable<HostOutside['issues']>['read']>(() => late.promise);
  const f = await studio({ timeoutMs: 10, issues: { source, read } });
  expect(await (await f.read()).json()).toEqual({ issues: { source, state: 'unknown' } });
  expect(read.mock.lastCall?.[0].signal.aborted).toBe(true);
  late.resolve({ topics: [topic] });
  await late.promise;
  expect(read).toHaveBeenCalledTimes(1);
});

it('treats a late answer as unknown even if the hook kept the timer from firing', async () => {
  const read = vi.fn(async () => {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);
    return { topics: [topic] };
  });
  const f = await studio({ timeoutMs: 5, issues: { source, read } });
  expect(await (await f.read()).json()).toEqual({ issues: { source, state: 'unknown' } });
  expect(read).toHaveBeenCalledTimes(1);
});

it('keeps the host source and topics out of a studio turn and its prompt', async () => {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    exitCode: null,
    signalCode: null,
  }) as unknown as ChildProcess;
  let input = '';
  child.stdin?.on('data', (chunk) => {
    input += chunk;
  });
  const start = vi.fn<Start>(() => child);
  const read = vi.fn(async () => ({ topics: [topic] }));
  const f = await studio({ issues: { source, read } }, start);
  expect((await (await f.read()).json()).issues).toEqual({ source, state: 'ok', topics: [topic] });
  const chat = await f.engine.create({ work: 'loop', page: 'brief' });
  const response = await f.call(`/api/chats/${chat.id}/send`, {
    method: 'POST',
    headers: { origin: f.url, authorization: 'own' },
    body: JSON.stringify({ text: 'Review the brief' }),
  });
  expect(response.status).toBe(202);
  await expect.poll(() => promptText(input)).toContain('Review the brief');
  child.emit('close', 1);
  const turn = [
    promptText(input),
    JSON.stringify(start.mock.lastCall),
    JSON.stringify(f.engine.get(chat.id)),
  ].join('\n');
  for (const secret of [source, topic.id, topic.title, topic.summary])
    expect(turn).not.toContain(secret);
  expect(read).toHaveBeenCalledTimes(1);
});
