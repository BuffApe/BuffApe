import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { PassThrough } from 'node:stream';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { defaultMergeTools } from './commands/change-merge.ts';
import type { HostMerge } from './commands/ui/merge-authority.ts';
import {
  ChatEngine,
  chatRoutes,
  createUiServer,
  listenLocal,
  Runner,
  Stack,
  studioRoutes,
  studioState,
} from './commands/ui/server.ts';
import { clearProducts, git } from './test/autopilot-fixture.ts';
import { fixtureHost, mergeFixture, mergeViewer } from './test/merge-authority-fixture.ts';

const servers: Server[] = [];
const engines: ChatEngine[] = [];
afterEach(async () => {
  await Promise.all(engines.splice(0).map((e) => e.shutdown()));
  await Promise.all(
    servers.splice(0).map((s) => new Promise<void>((done) => s.close(() => done()))),
  );
  vi.restoreAllMocks();
});
afterAll(clearProducts);
function options(root: string) {
  return {
    product: 'Fixture',
    script: async () => '',
    runner: new Runner(root),
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
}
async function hosted(f: ReturnType<typeof mergeFixture>, merge: HostMerge, engine?: ChatEngine) {
  const config = options(f.root);
  const server = createUiServer({
    ...config,
    merge,
    signIn: async (req) => ({
      viewer:
        req.headers.authorization === 'reader'
          ? { ...mergeViewer, rights: [] }
          : req.headers.authorization === 'other'
            ? { ...mergeViewer, name: 'Other', email: 'other@example.test' }
            : mergeViewer,
    }),
    routes: [
      ...studioRoutes(
        f.root,
        studioState(f.root, config, async () => []),
      ),
      ...(engine ? chatRoutes(engine) : []),
    ],
  });
  servers.push(server);
  const url = `http://127.0.0.1:${await listenLocal(server, 0)}`;
  const call = async (path: string, body?: unknown, who = 'sender', origin = url) => {
    const res = await fetch(`${url}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        origin,
        authorization: who,
        'content-type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: await res.json() };
  };
  return { call, server };
}

describe('the real hosted studio merge doors', { timeout: 30000 }, () => {
  it('delegates the person button too and preserves a display-only receipt', async () => {
    const f = mergeFixture();
    const host = vi.fn(fixtureHost(f.root));
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
    const { call } = await hosted(f, host);
    const result = await call('/api/merge', { change: 'C-001' });
    expect(result).toMatchObject({
      status: 200,
      body: { ok: true, head: f.head, receipt: '<b>queue receipt</b>' },
    });
    expect(host).toHaveBeenCalledOnce();
    expect(host.mock.calls[0]?.[0].viewer).toEqual(mergeViewer);
    expect(host.mock.calls[0]?.[0].agent).toBeUndefined();
    expect(git(f.root, 'rev-parse', 'main')).not.toBe(f.base);
  });
  it('Origin and build rights refuse before checks or delegation', async () => {
    const f = mergeFixture();
    const host = vi.fn<HostMerge>(async () => ({ status: 'pending' }));
    const check = vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
    const { call } = await hosted(f, host);
    expect((await call('/api/merge', { change: 'C-001' }, 'reader')).status).toBe(403);
    expect(
      (await call('/api/merge', { change: 'C-001' }, 'sender', 'https://other.example.test'))
        .status,
    ).toBe(403);
    expect(check).not.toHaveBeenCalled();
    expect(host).not.toHaveBeenCalled();
  });
  it('real reads show the wait with when it was asked and never ask the host again', async () => {
    const f = mergeFixture();
    const host = vi.fn<HostMerge>(async () => ({ status: 'pending' }));
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
    const { call } = await hosted(f, host);
    expect(await call('/api/merge', { change: 'C-001' })).toMatchObject({
      status: 202,
      body: { status: 'pending' },
    });
    const first = await call('/api/studio');
    // A wait is not the merge lock.
    expect(first.body.work.merging).toBeNull();
    expect(first.body.work.autopilot).toBeUndefined();
    expect(first.body.work.merges).toMatchObject([
      { change: 'C-001', kind: 'waiting', detail: expect.stringContaining('Asked') },
    ]);
    expect(first.body.runs['host-merge:C-001']).toBeUndefined();
    await call('/api/studio');
    expect((await call('/api/merge', { change: 'C-001' })).status).toBe(202);
    expect(host).toHaveBeenCalledOnce();
  });
  it('a later host merge is observed by a read and its notice stays derived, not stored', async () => {
    const f = mergeFixture();
    const host = vi.fn<HostMerge>(async () => ({ status: 'pending' }));
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
    const { call } = await hosted(f, host);
    await call('/api/merge', { change: 'C-001' });
    await call('/api/studio');
    git(f.root, 'merge', '--no-ff', '--no-edit', f.head);
    const next = await call('/api/studio');
    expect(next.body.work.merging).toBeNull();
    expect(next.body.work.merges).toMatchObject([
      { change: 'C-001', kind: 'merged', detail: `The host merged ${f.head.slice(0, 12)}.` },
    ]);
    expect(Object.keys(next.body.runs).filter((id) => id.startsWith('host-merge:'))).toEqual([]);
    expect((await call('/api/studio')).body.work.merges).toEqual(next.body.work.merges);
    expect(host).toHaveBeenCalledOnce();
  });
  it('server-only configuration reaches the real sending turn and another viewer cannot replace its snapshot', async () => {
    const f = mergeFixture();
    const host = vi.fn<HostMerge>(async () => ({ status: 'pending' }));
    let child!: ChildProcess;
    const engine = new ChatEngine(f.root, {
      detect: async () => [{ id: 'claude', state: 'ready' }],
      start: () => {
        child = Object.assign(new EventEmitter(), {
          stdin: new PassThrough(),
          stdout: new PassThrough(),
          stderr: new PassThrough(),
        }) as unknown as ChildProcess;
        return child;
      },
    });
    engines.push(engine);
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
    const { call } = await hosted(f, host, engine);
    const chat = await engine.create({ page: 'work', work: 'validation', change: 'C-001' });
    expect((await call(`/api/chats/${chat.id}/send`, { text: 'Continue' })).status).toBe(202);
    await call('/api/studio', undefined, 'other');
    child.stdout?.emit(
      'data',
      readFileSync(new URL('./fixtures/chat/claude.jsonl', import.meta.url), 'utf8'),
    );
    child.emit('close', 0);
    await vi.waitFor(() => expect(host).toHaveBeenCalledOnce(), { timeout: 10000 });
    await vi.waitFor(() => expect(engine.get(chat.id)?.state).toBe('idle'), { timeout: 10000 });
    expect(host.mock.calls[0]?.[0]).toMatchObject({ viewer: mergeViewer, agent: 'claude' });
    expect(engine.get(chat.id)?.messages.at(-2)).toMatchObject({
      text: 'Waiting for the host to merge.',
    });
    expect(JSON.stringify(engine.get(chat.id))).not.toContain('sender@example.test');
  });
  it('requires signIn and valid bounds; engine hooks alone grant no identity and conflicts refuse', async () => {
    const f = mergeFixture();
    const merge: HostMerge = async () => ({ status: 'pending' });
    expect(() => createUiServer({ ...options(f.root), merge })).toThrow(/signIn/);
    for (const bound of [0, 30001, 1.5])
      expect(() =>
        createUiServer({
          ...options(f.root),
          signIn: async () => ({ viewer: mergeViewer }),
          merge,
          mergeTimeoutMs: bound,
        }),
      ).toThrow();
    const engine = new ChatEngine(f.root, { merge });
    engines.push(engine);
    await expect(engine.send('missing', 'Continue')).rejects.toThrow(/verified/);
    await expect(
      engine.send('missing', 'Continue', [], false, {
        hosted: true,
        identity: { viewer: mergeViewer },
        mergeServer: true,
        merge: async () => ({ status: 'pending' }),
      }),
    ).rejects.toThrow(/configuration/);
    const boundEngine = new ChatEngine(f.root, { merge, mergeTimeoutMs: 2 });
    engines.push(boundEngine);
    await expect(
      boundEngine.send('missing', 'Continue', [], false, {
        hosted: true,
        identity: { viewer: mergeViewer },
        mergeServer: true,
        merge,
      }),
    ).rejects.toThrow(/configuration/);
  });
  it('server shutdown cancels a waiting person merge', async () => {
    const f = mergeFixture();
    const host = vi.fn<HostMerge>(() => new Promise(() => {}));
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
    const { call, server } = await hosted(f, host);
    const request = call('/api/merge', { change: 'C-001' });
    await vi.waitFor(() => expect(host).toHaveBeenCalledOnce(), { timeout: 10000 });
    server.close();
    expect(await request).toMatchObject({ status: 409, body: { code: 'merge_authority_error' } });
    expect(host.mock.calls[0]?.[0].signal.aborted).toBe(true);
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.base);
  });
});
