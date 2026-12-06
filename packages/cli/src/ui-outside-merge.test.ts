// Merge on an outside change: one call to the host's `act`, in the studio's one merge queue.
import { existsSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, Server } from 'node:http';
import { join } from 'node:path';
import { type Viewer, workbenchApi } from '@buffcore/contracts/workbench';
import { afterEach, expect, it, vi } from 'vitest';
import { defaultMergeTools, locked } from './commands/change-merge.ts';
import { mergeLockName } from './commands/change-merge-lock.ts';
import { localIdentity } from './commands/ui/host.ts';
import { mergeHoldPath, writeMergeHold } from './commands/ui/merge-hold.ts';
import { outsideMergeRoute } from './commands/ui/outside-merge.ts';
import { Runner } from './commands/ui/runner.ts';
import { createUiServer, type HostOutside, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { clearRepos, git, repo } from './test/worktree-fixture.ts';

// Real Git repositories: the default 5 s is too short on a busy computer.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

type Act = NonNullable<NonNullable<HostOutside['changes']>['act']>;
const servers: Server[] = [];
const builder: Viewer = { name: 'Builder', role: 'builder', rights: ['read:runs', 'build'] };
const reader: Viewer = { name: 'Reader', role: 'reader', rights: ['read:runs'] };
const read = async () => ({ changes: [] });

async function studio(act?: Act, timeoutMs?: number) {
  const root = repo();
  const stack = new Stack(root, { app: '', admin: '', api: '' });
  const server = createUiServer({
    product: 'Fixture',
    script: async () => '',
    stack,
    runner: new Runner(root),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    outside: { changes: { source: 'Review', read, ...(act ? { act } : {}) }, timeoutMs },
    signIn: async ({ headers }) =>
      headers.authorization === 'none'
        ? null
        : {
            viewer: headers.authorization === 'reader' ? reader : builder,
            machine: { name: 'Seat', short: 'seat' },
          },
    routes: studioRoutes(root, async () => ({
      product: { name: 'Fixture', branch: 'main' },
      agents: { file: null, found: [] },
      stack: stack.info(),
      runs: {},
      seeds: [],
    })),
  });
  servers.push(server);
  const url = `http://127.0.0.1:${await listenLocal(server, 0)}`;
  const merge = async (change = 'PR-7', headers: Record<string, string> = {}) => {
    const response = await fetch(`${url}${workbenchApi.outsideMerge}`, {
      method: 'POST',
      headers: { origin: url, ...headers },
      body: JSON.stringify({ change }),
    });
    return { status: response.status, body: await response.json() };
  };
  const lock = join(
    git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir'),
    mergeLockName,
  );
  return { root, url, merge, lock, main: () => git(root, 'rev-parse', 'main') };
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  clearRepos();
});

it('calls act once with the change and the verified viewer, and answers in its form', async () => {
  const act = vi.fn<Act>(async () => ({ status: 'merged', receipt: 'PR 7 merged' }));
  const f = await studio(act);
  const state = await (await fetch(`${f.url}/api/studio`, { headers: { origin: f.url } })).json();
  expect(state.outside).toEqual({ changes: { source: 'Review' }, merges: true });
  expect(act).not.toHaveBeenCalled();
  expect(await f.merge()).toEqual({
    status: 200,
    body: { status: 'merged', receipt: 'PR 7 merged' },
  });
  expect(act).toHaveBeenCalledTimes(1);
  expect(act.mock.lastCall).toStrictEqual([
    { viewer: builder, change: 'PR-7', signal: expect.any(AbortSignal) },
  ]);
  expect(Object.isFrozen(act.mock.lastCall?.[0].viewer)).toBe(true);
  expect(existsSync(f.lock)).toBe(false);
  act.mockResolvedValueOnce({ status: 'pending' });
  expect(await f.merge()).toEqual({ status: 202, body: { status: 'pending' } });
});

it('lets only a signed-in person with the build right, from the page, merge', async () => {
  const act = vi.fn<Act>(async () => ({ status: 'merged' }));
  const f = await studio(act);
  expect((await f.merge('PR-7', { authorization: 'none' })).status).toBe(401);
  expect((await f.merge('PR-7', { authorization: 'reader' })).status).toBe(403);
  const foreign = await fetch(`${f.url}${workbenchApi.outsideMerge}`, {
    method: 'POST',
    headers: { origin: 'https://another.example' },
    body: JSON.stringify({ change: 'PR-7' }),
  });
  expect(foreign.status).toBe(403);
  expect((await f.merge('bad id\n')).status).toBe(400);
  expect(act).not.toHaveBeenCalled();
});

it('is not refused by the Autopilot hold, on or unreadable, as a person’s inside merge is not', async () => {
  const act = vi.fn<Act>(async () => ({ status: 'merged' }));
  const f = await studio(act);
  const hold = mergeHoldPath(f.root);
  if (!hold) throw new Error('no hold path');
  await writeMergeHold(hold, true);
  expect(await f.merge()).toEqual({ status: 200, body: { status: 'merged' } });
  writeFileSync(hold, 'garbled');
  expect(await f.merge()).toEqual({ status: 200, body: { status: 'merged' } });
  expect(act).toHaveBeenCalledTimes(2);
});

it('waits behind a running studio merge, and a studio merge waits behind it', async () => {
  const running = Promise.withResolvers<void>();
  const asked = Promise.withResolvers<void>();
  const act = vi.fn<Act>(async () => {
    asked.resolve();
    await running.promise;
    return { status: 'merged' };
  });
  const f = await studio(act);
  const studioMerge = Promise.withResolvers<void>();
  const inside = locked(f.root, 'C-001', defaultMergeTools, () => studioMerge.promise);
  await vi.waitFor(() => expect(existsSync(f.lock)).toBe(true));
  expect(await f.merge()).toEqual({ status: 409, body: { status: 'busy' } });
  expect(act).not.toHaveBeenCalled();
  studioMerge.resolve();
  await inside;

  const outside = f.merge();
  await asked.promise;
  const second = await locked(f.root, 'C-002', defaultMergeTools, async () => 'merged');
  expect(second).toMatchObject({ ok: false, reason: 'busy' });
  running.resolve();
  expect((await outside).body).toEqual({ status: 'merged' });
  expect(existsSync(f.lock)).toBe(false);
  expect(await locked(f.root, 'C-002', defaultMergeTools, async () => 'merged')).toBe('merged');
});

it.each<[string, Act, object]>([
  [
    'refuses',
    async () => ({ status: 'refused', code: 'checks_failed' }),
    { status: 'refused', code: 'checks_failed' },
  ],
  [
    'times out',
    ({ signal }) =>
      new Promise((_, fail) => signal.addEventListener('abort', () => fail(new Error('stopped')))),
    { status: 'timeout' },
  ],
  [
    'throws',
    async () => {
      throw new Error('private host failure');
    },
    { status: 'error' },
  ],
  [
    'answers out of form',
    async () => ({ status: 'merged', token: 'x' }) as never,
    { status: 'error' },
  ],
])('shows why when act %s, and changes nothing', async (_kind, answer, body) => {
  const act = vi.fn<Act>(answer);
  const f = await studio(act, 50);
  const before = f.main();
  expect(await f.merge()).toEqual({ status: 409, body });
  expect(act).toHaveBeenCalledTimes(1);
  expect(f.main()).toBe(before);
  await vi.waitFor(() => expect(existsSync(f.lock)).toBe(false));
});

it('keeps the queue taken until a timed-out act settles, then frees it', async () => {
  const running = Promise.withResolvers<{ status: 'merged' }>();
  const act = vi.fn<Act>(() => running.promise);
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  // A wide limit: the bound (four limits) must outlast the checks below on a busy computer.
  const f = await studio(act, 3_000);
  expect(await f.merge()).toEqual({ status: 409, body: { status: 'timeout' } });
  expect(act.mock.lastCall?.[0].signal.aborted).toBe(true);
  // The host may still be merging: a second press and a studio merge both meet a busy queue.
  expect(existsSync(f.lock)).toBe(true);
  expect(await f.merge()).toEqual({ status: 409, body: { status: 'busy' } });
  expect(await locked(f.root, 'C-003', defaultMergeTools, async () => 'merged')).toMatchObject({
    ok: false,
    reason: 'busy',
  });
  expect(act).toHaveBeenCalledTimes(1);
  running.resolve({ status: 'merged' });
  await vi.waitFor(() => expect(existsSync(f.lock)).toBe(false));
  expect(log).not.toHaveBeenCalled();
  log.mockRestore();
});

it('frees the queue and logs it when act never settles within the bound', async () => {
  const act = vi.fn<Act>(() => new Promise(() => {}));
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const f = await studio(act, 20);
  expect(await f.merge()).toEqual({ status: 409, body: { status: 'timeout' } });
  await vi.waitFor(() => expect(existsSync(f.lock)).toBe(false));
  expect(log).toHaveBeenCalledTimes(1);
  expect(String(log.mock.lastCall?.[0])).toContain('PR-7');
  log.mockRestore();
  expect((await f.merge()).body).toEqual({ status: 'timeout' });
});

it('answers 404 in a local studio and never calls act', async () => {
  const root = repo();
  const act = vi.fn<Act>(async () => ({ status: 'merged' }));
  const answer = await outsideMergeRoute(root).handle({
    hosted: false,
    identity: localIdentity(),
    outside: { changes: { source: 'Review', read, act } },
    params: {},
    body: async () => ({ change: 'PR-7' }),
    req: {} as IncomingMessage,
  });
  expect(answer.status).toBe(404);
  expect(act).not.toHaveBeenCalled();
  // And a local studio cannot register outside sources at all.
  expect(() =>
    createUiServer({
      product: 'Fixture',
      script: async () => '',
      stack: new Stack(root, { app: '', admin: '', api: '' }),
      runner: new Runner(root),
      plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
      outside: { changes: { source: 'Review', read, act } },
    }),
  ).toThrow();
});

it('without act, offers no Merge and refuses the route', async () => {
  const f = await studio();
  const state = await (await fetch(`${f.url}/api/studio`, { headers: { origin: f.url } })).json();
  expect(state.outside).toEqual({ changes: { source: 'Review' } });
  expect((await f.merge()).status).toBe(404);
});

it('refuses an act that is not a function when the server is made', () => {
  const root = repo();
  expect(() =>
    createUiServer({
      product: 'Fixture',
      script: async () => '',
      stack: new Stack(root, { app: '', admin: '', api: '' }),
      runner: new Runner(root),
      plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
      outside: { changes: { source: 'Review', read, act: 'merge' as never } },
      signIn: async () => ({ viewer: builder }),
    }),
  ).toThrow();
});
