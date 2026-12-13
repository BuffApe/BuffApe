import { type ChildProcess, type SpawnOptions, spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import type { CoreEnv } from '@buffcore/config';
import { afterEach, expect, it, vi } from 'vitest';
import { dev } from './commands/dev.ts';
import { watchDevReady } from './commands/dev-ready.ts';
import { readState, updateState } from './community-state.ts';

const subprocess = await vi.importActual<typeof import('node:child_process')>('node:child_process');

let root = '';
let build = false;
const env = {
  APE_ENV: 'development' as CoreEnv['APE_ENV'],
  APE_API_PORT: 9510,
  APE_API_URL: 'http://localhost:9510',
  APE_ADMIN_URL: 'http://localhost:9511',
  APE_APP_URL: 'http://localhost:9512',
};
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => root,
  loadProduct: async () => ({
    name: 'Fixture',
    processes: build
      ? [
          {
            name: 'fixture',
            build: 'services/fixture',
            health: ['true'],
            size: { cpus: 1, memoryMb: 128 },
          },
        ]
      : [],
  }),
}));
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: vi.fn(),
  spawnSync: vi.fn(() => ({ status: 0 })),
}));
vi.mock('./commands/services/reachability.ts', async (original) => ({
  ...(await original<typeof import('./commands/services/reachability.ts')>()),
  unavailableService: async () => undefined,
}));

const children: ChildProcess[] = [];
const spawnDev = vi.mocked<(command: string, options: SpawnOptions) => ChildProcess>(spawn);
const devCalls = () => spawnDev.mock.calls.filter(([command]) => command !== 'docker');
let stop: (() => void)[] = [];
afterEach(async () => {
  for (const child of children.splice(0)) child.emit('close', 0);
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    for (const listener of stop) process.removeListener(signal, listener);
  stop = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  build = false;
  if (root) await rm(root, { recursive: true, force: true });
});

async function start(
  environment: CoreEnv['APE_ENV'] = 'development',
  appDotenv?: string,
  addresses: Partial<typeof env> = env,
  composeExit?: number,
) {
  // The machine's own settings (a dev store's example S3 keys, say) never reach the env check.
  for (const key of Object.keys(process.env))
    if (/^(APE_|TURNSTILE_|DATABASE_URL$|REDIS_URL$)/.test(key)) vi.stubEnv(key, undefined);
  // The community cue writes `appRan`: into a folder of the test's own, never the real one.
  vi.stubEnv('APE_CONFIG_HOME', await mkdtemp(join(tmpdir(), 'ape-dev-ready-home-')));
  vi.stubEnv('APE_ENV', environment);
  vi.stubEnv('APE_API_PORT', addresses.APE_API_PORT?.toString());
  vi.stubEnv('APE_API_URL', addresses.APE_API_URL);
  vi.stubEnv('APE_ADMIN_URL', addresses.APE_ADMIN_URL);
  vi.stubEnv('APE_APP_URL', addresses.APE_APP_URL);
  vi.stubEnv('DATABASE_URL', 'postgres://u:p@127.0.0.1:4332/db');
  vi.stubEnv('REDIS_URL', 'redis://127.0.0.1:4379');
  vi.stubEnv('APE_AUTH_SECRET', 'x'.repeat(32));
  vi.stubEnv('APE_ENCRYPTION_KEY', Buffer.alloc(32, 1).toString('base64'));
  vi.stubEnv('TURNSTILE_SITE_KEY', 'made-up-site');
  vi.stubEnv('TURNSTILE_SECRET_KEY', 'made-up-secret');
  await mkdir(resolve('.ape'), { recursive: true });
  root = await mkdtemp(join(resolve('.ape'), 'st3-dev-'));
  for (const folder of ['infra/docker', 'admin', 'app'])
    await mkdir(join(root, folder), { recursive: true });
  for (const file of ['infra/docker/compose.yml', 'admin/package.json', 'app/package.json'])
    await writeFile(join(root, file), '{}');
  if (appDotenv) await writeFile(join(root, 'app/.env.local'), appDotenv);
  build = composeExit !== undefined;
  if (build) {
    await mkdir(join(root, 'services/fixture'), { recursive: true });
    await writeFile(join(root, 'services/fixture/Dockerfile'), 'FROM scratch\n');
  }
  vi.stubEnv('APE_DEV_SERVICES', 'docker');
  vi.stubEnv('LANG', 'en');
  const composeBuild = [
    '-e',
    `process.stdout.write('old build output\\n');
     process.stdout.write('Z'.repeat(17 * 1024 * 1024));
     process.stdout.write('\\nlast build output\\n');
     process.stderr.write('build diagnostic: fixture-private-token\\n');
     process.exitCode = ${composeExit ?? 0};`,
  ];
  vi.stubEnv('COMPOSE_FIXTURE_SECRET', 'fixture-private-token');
  vi.mocked(spawnSync).mockImplementation((command, _args, options) =>
    command === 'docker' && composeExit !== undefined
      ? subprocess.spawnSync(process.execPath, composeBuild, options)
      : ({ status: 0 } as ReturnType<typeof spawnSync>),
  );
  spawnDev.mockClear().mockImplementation((command) => {
    if (command === 'docker' && build)
      return subprocess.spawn(process.execPath, composeBuild, {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      exitCode: null,
      signalCode: null,
      pid: 123,
    }) as unknown as ChildProcess;
    if (command === 'docker') queueMicrotask(() => child.emit('close', 0));
    else children.push(child);
    return child;
  });
  vi.spyOn(process, 'once').mockImplementation((event, listener) => {
    if (event === 'SIGINT' || event === 'SIGTERM') stop.push(listener);
    return process;
  });
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.useFakeTimers();
  await dev();
  return log;
}

it('passes the default development addresses through to the API, admin and app', async () => {
  const log = await start('development', undefined, {});
  const [api, admin, app] = devCalls().map(([, options]) => options.env);
  expect(api).toMatchObject({
    APE_API_URL: 'http://127.0.0.1:4300',
    APE_ADMIN_URL: 'http://127.0.0.1:4301',
    APE_APP_URL: 'http://127.0.0.1:4302',
  });
  expect(admin).toMatchObject({
    VITE_API_URL: 'http://127.0.0.1:4300',
    VITE_APP_URL: 'http://127.0.0.1:4302',
  });
  expect(app?.EXPO_PUBLIC_API_URL).toBe('http://127.0.0.1:4300');
  expect(log).toHaveBeenCalledWith(
    'API http://127.0.0.1:4300 · admin http://127.0.0.1:4301 · app http://127.0.0.1:4302',
  );
});

it('keeps explicit localhost addresses as given in development', async () => {
  const log = await start('development', undefined, env);
  const [api, admin, app] = devCalls().map(([, options]) => options.env);
  expect(api).toMatchObject({
    APE_API_URL: 'http://localhost:9510',
    APE_ADMIN_URL: 'http://localhost:9511',
    APE_APP_URL: 'http://localhost:9512',
  });
  expect(admin).toMatchObject({
    VITE_API_URL: 'http://localhost:9510',
    VITE_APP_URL: 'http://localhost:9512',
  });
  expect(app?.EXPO_PUBLIC_API_URL).toBe('http://localhost:9510');
  expect(log).toHaveBeenCalledWith(
    'API http://localhost:9510 · admin http://localhost:9511 · app http://localhost:9512',
  );
});

it('keeps the existing fallback addresses outside development', async () => {
  await start('production', undefined, {});
  const [, admin, app] = devCalls().map(([, options]) => options.env);
  expect(admin?.VITE_API_URL).toBe('http://localhost:4300');
  expect(app?.EXPO_PUBLIC_API_URL).toBe('http://localhost:4300');
});

it.each([
  ['development', undefined, 'http://127.0.0.1:9520'],
  ['development', 'http://127.0.0.1:9550', 'http://127.0.0.1:9550'],
  ['development', '', ''],
  ['staging', undefined, undefined],
  ['production', undefined, undefined],
] as const)(
  'passes the Studio origin only to the development app (%s, %s)',
  async (mode, supplied, expected) => {
    vi.stubEnv('EXPO_PUBLIC_STUDIO_ORIGIN', supplied);
    await start(mode);
    const spawned = devCalls().map(([, options]) => options.env);
    expect(spawned.map((environment) => environment?.EXPO_PUBLIC_STUDIO_ORIGIN)).toEqual([
      supplied,
      supplied,
      expected,
    ]);
    expect(process.env.EXPO_PUBLIC_STUDIO_ORIGIN).toBe(supplied);
  },
);

it('leaves an app-local Studio origin for Expo to load', async () => {
  vi.stubEnv('EXPO_PUBLIC_STUDIO_ORIGIN', undefined);
  vi.stubEnv('EXPO_NO_DOTENV', undefined);
  await start('development', 'EXPO_PUBLIC_STUDIO_ORIGIN="http://127.0.0.1:9550"\n');
  expect(devCalls()[2]?.[1].env?.EXPO_PUBLIC_STUDIO_ORIGIN).toBeUndefined();
});

it('starts development after a Compose build writes over 16 MiB to stdout', async () => {
  const error = await start('development', undefined, env, 0).then(
    () => undefined,
    (error: Error) => error.message.slice(-200),
  );
  expect(error).toBeUndefined();
  expect(spawn).toHaveBeenCalledWith('docker', expect.arrayContaining(['--build']), {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  expect(devCalls()).toHaveLength(4);
}, 120_000);

it('reports a bounded, redacted tail when a large Compose build fails', async () => {
  const error = await start('development', undefined, env, 1).catch((error: Error) => error);
  expect(error).toBeInstanceOf(Error);
  const { message } = error as Error;
  expect(message.length).toBeLessThanOrEqual(16 * 1024);
  expect(message.slice(-200)).toContain('last build output\nbuild diagnostic: [redacted]');
  expect(message.includes('fixture-private-token')).toBe(false);
  expect(message.includes('old build output')).toBe(false);
  expect(devCalls()).toHaveLength(0);
}, 120_000);

it('prints one ready URL only after every server answers and every child has started', async () => {
  const up = new Set<string>();
  const fetch = vi.fn(async (url: string | URL | Request) => ({
    status: up.has(String(url)) ? 200 : 503,
  }));
  vi.stubGlobal('fetch', fetch);
  const log = await start();
  const ready = () => log.mock.calls.filter(([line]) => String(line).startsWith('Ready:'));
  expect(ready()).toEqual([]);
  for (const child of children) child.emit('spawn');
  up.add(env.APE_API_URL);
  up.add(env.APE_ADMIN_URL);
  await vi.advanceTimersByTimeAsync(1000);
  expect(ready()).toEqual([]);
  up.add(env.APE_APP_URL);
  await vi.advanceTimersByTimeAsync(1000);
  expect(ready()).toEqual([['Ready: http://localhost:9511']]);
  const calls = fetch.mock.calls.length;
  await vi.advanceTimersByTimeAsync(2000);
  expect(ready()).toHaveLength(1);
  expect(fetch).toHaveBeenCalledTimes(calls);
  expect(spawn).toHaveBeenCalledWith('docker', expect.arrayContaining(['up', '-d', '--wait']), {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
});

it('never announces ready after a child spawn error', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ status: 200 })),
  );
  const log = await start();
  for (const child of children) child.emit('spawn');
  children[0]?.emit('error', new Error('fixture failed'));
  await vi.advanceTimersByTimeAsync(3000);
  expect(log.mock.calls.some(([line]) => String(line).startsWith('Ready:'))).toBe(false);
});

it("names the console at /app when a package answers the product's root", async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ status: 200 })),
  );
  vi.useFakeTimers();
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const child = new EventEmitter() as ChildProcess;
  const entries = [{ name: 'admin', cwd: '.', command: 'vite' }];
  const stop = watchDevReady(entries, [child], env, `${env.APE_ADMIN_URL}/app`);
  child.emit('spawn');
  await vi.advanceTimersByTimeAsync(500);
  expect(log).toHaveBeenCalledWith('Ready: http://localhost:9511/app');
  stop();
});

it('cancels every probe body, so a large unread page cannot stall the HTTP parser', async () => {
  const cancel = vi.fn(async () => {});
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ status: 404, body: { cancel } })),
  );
  vi.useFakeTimers();
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const child = new EventEmitter() as ChildProcess;
  const entries = [
    { name: 'api', cwd: '.', command: 'tsx' },
    { name: 'admin', cwd: '.', command: 'vite' },
  ];
  const stop = watchDevReady(entries, [child], env);
  child.emit('spawn');
  await vi.advanceTimersByTimeAsync(500);
  expect(log).toHaveBeenCalledWith('Ready: http://localhost:9511');
  expect(cancel).toHaveBeenCalledTimes(2);
  stop();
});

it('prints the community cue once after the ready line, and records that an app ran', async () => {
  const home = await mkdtemp(join(tmpdir(), 'ape-dev-ready-cue-'));
  vi.stubEnv('APE_CONFIG_HOME', home);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ status: 200 })),
  );
  vi.useFakeTimers();
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const run = async () => {
    log.mockClear();
    const child = new EventEmitter() as ChildProcess;
    const stop = watchDevReady([{ name: 'api', cwd: '.', command: 'tsx' }], [child], env);
    child.emit('spawn');
    await vi.advanceTimersByTimeAsync(1000);
    stop();
    return log.mock.calls.map(([line]) => String(line));
  };
  const lines = await run();
  expect(lines[0]).toBe('Ready: http://localhost:9510');
  expect(lines.slice(1)).toHaveLength(1);
  expect(lines[1]).toContain('ape usage sample');
  expect(readState(home).appRan).not.toBeNull();
  updateState((s) => Object.assign(s, { usage: 'off', letter: 'declined', star: 'done' }), home);
  expect(await run()).toEqual(['Ready: http://localhost:9510']);
  await rm(home, { recursive: true, force: true });
});
