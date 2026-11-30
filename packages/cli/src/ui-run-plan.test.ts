import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo, Server } from 'node:net';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as shutdown from './commands/ui/chat/shutdown.ts';
import { ui } from './commands/ui/index.ts';
import * as productPlan from './commands/ui/product-plan.ts';
import { Runner } from './commands/ui/runner.ts';
import type { Plan } from './commands/ui/server.ts';
import * as serverModule from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import * as project from './project.ts';

vi.mock('./commands/ui/chat/turn.ts', () => ({
  ChatEngine: class {
    ready = Promise.resolve();
    stopAll() {}
  },
}));
vi.mock('./commands/ui/chat/routes.ts', () => ({ chatRoutes: () => [] }));
vi.mock('./commands/ui/studio-routes.ts', () => ({ studioRoutes: () => [] }));
vi.mock('./commands/ui/studio-state.ts', () => ({ studioState: () => ({}) }));

const empty: Plan = { changes: [], seeds: [], prototypeHome: false };
const written: Plan = {
  changes: [{ id: 'C-001', title: 'First thing', type: 'feature', milestone: 'First' }],
  seeds: ['minimal'],
  prototypeHome: true,
};
const servers: Server[] = [];
const folders: string[] = [];
const intervals: NodeJS.Timeout[] = [];

afterEach(async () => {
  for (const server of servers.splice(0))
    await new Promise<void>((done) => server.close(() => done()));
  for (const interval of intervals.splice(0)) clearInterval(interval);
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function client(server: Server, token?: string) {
  const { port } = server.address() as AddressInfo;
  return (path: string, id?: string) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method: id === undefined ? 'GET' : 'POST',
      headers: token ? { 'x-ape-token': token } : { origin: `http://127.0.0.1:${port}` },
      ...(id === undefined ? {} : { body: JSON.stringify({ id }) }),
    });
}

async function local(initial = empty) {
  const root = mkdtempSync(resolve('.ape-fu22-plan-'));
  folders.push(root);
  const file = resolve(root, 'plan.json');
  writeFileSync(file, JSON.stringify(initial));
  // Stand in for the reader's child processes; keep a real file written after startup.
  const read = vi.spyOn(productPlan, 'readProductPlan').mockImplementation(async (cwd) => {
    expect(cwd).toBe(root);
    return JSON.parse(readFileSync(file, 'utf8')) as Plan;
  });
  vi.spyOn(project, 'findRoot').mockReturnValue(root);
  vi.spyOn(project, 'loadEnv').mockReturnValue({} as ReturnType<typeof project.loadEnv>);
  vi.spyOn(project, 'loadProduct').mockResolvedValue({ name: 'Fixture' } as Awaited<
    ReturnType<typeof project.loadProduct>
  >);
  vi.spyOn(shutdown, 'installShutdown').mockImplementation(() => {});
  vi.spyOn(Stack.prototype, 'check').mockResolvedValue();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const run = vi.spyOn(Runner.prototype, 'run').mockReturnValue(true);
  const create = vi.spyOn(serverModule, 'createUiServer');
  const timer = vi.spyOn(globalThis, 'setInterval');
  await ui({ port: '0', open: false });
  const server = create.mock.results[0]?.value as Server;
  servers.push(server);
  intervals.push(...timer.mock.results.map((result) => result.value as NodeJS.Timeout));
  const call = client(server, create.mock.calls[0]?.[0].token);
  expect(read).toHaveBeenCalledTimes(1);
  return { call, read, run, write: () => writeFileSync(file, JSON.stringify(written)) };
}

async function hosted(plan: () => Plan) {
  const run = vi.fn(() => true);
  const server = serverModule.createUiServer({
    product: 'Hosted fixture',
    script: async () => '',
    stack: { info: () => ({}) } as Stack,
    runner: { run, all: () => ({}) } as unknown as Runner,
    plan,
    signIn: async () => ({
      viewer: { name: 'Host person', role: 'owner', rights: 'all' },
      machine: { name: 'Host', short: 'host' },
    }),
  });
  servers.push(server);
  await serverModule.listenLocal(server, 0);
  return { call: client(server), run };
}

describe('run routes learn a plan written after startup', () => {
  it.each([
    ['compare:C-001:1:2', ['prototype', 'compare', 'C-001']],
    ['change:C-001', ['change', 'C-001']],
    ['seed:minimal', ['seed', 'minimal']],
  ])('refreshes once for %s and keeps the plan for later runs and state', async (id, args) => {
    const { call, read, run, write } = await local();
    write();
    expect((await call('/api/run', id as string)).status).toBe(202);
    expect(read).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenLastCalledWith(
      id,
      expect.objectContaining({
        args: expect.arrayContaining(args as string[]),
      }),
    );
    for (const known of ['compare:C-001:1:2', 'change:C-001', 'seed:minimal'])
      expect((await call('/api/run', known)).status).toBe(202);
    expect(await (await call('/api/state')).json()).toMatchObject(written);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('runs known ids without another read, including malformed comparisons of a known change', async () => {
    const { call, read } = await local(written);
    for (const id of ['compare:C-001:1:2', 'change:C-001', 'seed:minimal'])
      expect((await call('/api/run', id)).status).toBe(202);
    expect((await call('/api/run', 'compare:C-001:bad:2')).status).toBe(400);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('still refuses an unknown id after exactly one refresh', async () => {
    const { call, read, run } = await local();
    const response = await call('/api/run', 'version:C-999');
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Nothing to run for version:C-999.' });
    expect(read).toHaveBeenCalledTimes(2);
    expect(run).not.toHaveBeenCalled();
  });

  it('keeps the existing refusal and cached plan when the refresh fails', async () => {
    const { call, read, run } = await local(written);
    read.mockRejectedValueOnce(new Error('Plan unavailable'));
    const response = await call('/api/run', 'version:C-999');
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Nothing to run for version:C-999.' });
    expect(read).toHaveBeenCalledTimes(2);
    expect(run).not.toHaveBeenCalled();
    expect((await call('/api/run', 'version:C-001')).status).toBe(409);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('does not refresh for commands that do not use the plan', async () => {
    const { call, read } = await local();
    expect((await call('/api/run', 'verify')).status).toBe(202);
    expect((await call('/api/run', 'build:unknown')).status).toBe(400);
    expect((await call('/api/run', 'unknown')).status).toBe(400);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('re-asks a hosted plan and uses its fresh result on this run and later ones', async () => {
    const plan = vi.fn<() => Plan>().mockReturnValueOnce(empty).mockReturnValue(written);
    const { call, run } = await hosted(plan);
    expect((await call('/api/run', 'version:C-001')).status).toBe(409);
    expect(plan).toHaveBeenCalledTimes(2);
    expect(run).not.toHaveBeenCalled();
    expect((await call('/api/run', 'compare:C-001:1:2')).status).toBe(202);
    expect(plan).toHaveBeenCalledTimes(3);
  });

  it.each(['unknown', 'throws'])('refuses when the hosted refresh %s', async (outcome) => {
    const plan = vi
      .fn<() => Plan>()
      .mockReturnValueOnce(empty)
      .mockImplementation(() => {
        if (outcome === 'throws') throw new Error('Plan unavailable');
        return empty;
      });
    const { call, run } = await hosted(plan);
    const response = await call('/api/run', 'version:C-001');
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Nothing to run for version:C-001.' });
    expect(plan).toHaveBeenCalledTimes(2);
    expect(run).not.toHaveBeenCalled();
  });
});
