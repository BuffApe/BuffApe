import { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { ProductProcess } from '@buffcore/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkApiAddress, clearExpoCache, dev, devProcesses } from './commands/dev.ts';
import { readDevRecord } from './commands/stop.ts';
import { devPorts } from './project.ts';

const dirs: string[] = [];
const fixture = vi.hoisted(() => ({ root: '', spawn: vi.fn() }));
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: fixture.spawn,
}));
vi.mock('./commands/services/probes.ts', () => {
  const reachable = async () => true;
  return { postgres: reachable, redis: reachable, storage: reachable };
});
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => fixture.root,
  loadEnv: () => block(4394),
}));
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** A product folder with these files. */
function product(...files: string[]) {
  const root = mkdtempSync(join(tmpdir(), 'ape-dev-'));
  dirs.push(root);
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), '');
  }
  return root;
}

/** One checkout's block: the API on 4394, the admin console on 4395, the web app on 4396. */
const block = (first: number): Parameters<typeof devProcesses>[2] => ({
  APE_ENV: 'development',
  APE_API_PORT: first,
  APE_API_URL: `http://localhost:${first}`,
  APE_ADMIN_URL: `http://localhost:${first + 1}`,
  APE_APP_URL: `http://localhost:${first + 2}`,
});

const names = (root: string, processes: ProductProcess[] = [], env = block(4394)) =>
  devProcesses(root, processes, env).map((p) => [p.name, p.command]);

describe('ape dev', () => {
  it("refuses .env's debugging options with hardening on, before starting anything", async () => {
    fixture.root = product('buffcore.config.ts', 'src/server.ts');
    writeFileSync(
      join(fixture.root, 'buffcore.config.ts'),
      "export default { name: 'fixture', hardening: { refuseDebugOptions: true } };",
    );
    writeFileSync(join(fixture.root, '.env'), 'NODE_OPTIONS=--inspect-brk=0\n');
    vi.stubEnv('APE_DEV_SERVICES', 'external');
    vi.stubEnv('NODE_OPTIONS', '');
    vi.stubEnv('LC_ALL', 'en');
    fixture.spawn.mockClear();
    await expect(dev()).rejects.toThrow(".env's NODE_OPTIONS carries Node's debugging or dump");
    expect(fixture.spawn).not.toHaveBeenCalled();
  });

  it('records exits and logs one capped line with only that process’s last ten redacted lines', async () => {
    fixture.root = product('buffcore.config.ts', 'src/server.ts', 'src/jobs.ts');
    writeFileSync(
      join(fixture.root, 'buffcore.config.ts'),
      "export default { name: 'fixture', processes: [{ name: 'jobs', entry: 'src/jobs.ts' }] };",
    );
    const secret = 'a-fixture-secret-value';
    const styled = '\x1b[32mready\x1b[0m';
    vi.stubEnv('APE_DEV_SERVICES', 'external');
    vi.stubEnv('DATABASE_URL', 'postgres://127.0.0.1:1/test');
    vi.stubEnv('APE_FIXTURE_SECRET', secret);
    vi.stubEnv('LC_ALL', 'en');
    const child = (pid: number) =>
      Object.assign(new ChildProcess(), {
        pid,
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      });
    const api = child(1234);
    const jobs = child(1235);
    fixture.spawn.mockReturnValueOnce(api).mockReturnValueOnce(jobs);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const exits = vi.spyOn(console, 'error').mockImplementation(() => {});
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const signals = ['SIGINT', 'SIGTERM'] as const;
    const before = signals.map((signal) => process.listeners(signal));
    try {
      await dev();
      jobs.stdout.write(`another-process ${styled} ${secret}\n`);
      for (let i = 1; i <= 12; i++) (i % 2 ? api.stdout : api.stderr).write(`line-${i}\n`);
      api.stdout.write(`${'x'.repeat(4000)} last ${secret.slice(0, 8)}`);
      api.emit('exit', 7, null);
      jobs.emit('exit', null, 'SIGTERM');
      const ended = [api.stdout, api.stderr, jobs.stdout, jobs.stderr].map((stream) => {
        const end = once(stream, 'end');
        stream.end(stream === api.stdout ? secret.slice(8) : undefined);
        return end;
      });
      await Promise.all(ended);
      api.emit('close', 7, null);
      jobs.emit('close', null, 'SIGTERM');
      expect(readDevRecord(fixture.root)?.children).toMatchObject([
        { name: 'api', exitCode: 7 },
        { name: 'jobs', signal: 'SIGTERM' },
      ]);
      expect(exits.mock.calls).toHaveLength(2);
      const line = String(exits.mock.calls[0]?.[0]);
      expect(line).toMatch(/^\[api\] Exit code 7\. Last output was line-4 \| /);
      expect(line.split(' | ')).toHaveLength(10);
      expect(line).toMatch(/line-12 \| x+ last \[redacted\]$/);
      expect(line.length).toBeLessThan(400);
      expect(line).not.toContain('another-process');
      expect(line).not.toContain(secret);
      const live = stdout.mock.calls.map(([chunk]) => chunk).join('');
      expect(live).not.toContain(secret);
      expect(live).toContain(`[jobs] another-process ${styled} [redacted]\n`);
      expect(exits.mock.calls[1]).toEqual([
        `[jobs] Signal SIGTERM. Last output was another-process ${styled} [redacted]`,
      ]);
    } finally {
      for (const [i, signal] of signals.entries())
        for (const listener of process.listeners(signal))
          if (!before[i]?.includes(listener)) process.removeListener(signal, listener);
    }
  });

  it('runs the API with hot reload, and the admin and web app when present', () => {
    const root = product(
      'apps/api/src/server.ts',
      'apps/admin/package.json',
      'apps/app/package.json',
    );
    expect(names(root)).toEqual([
      ['api', 'pnpm exec tsx watch --env-file-if-exists=.env apps/api/src/server.ts'],
      ['admin', 'pnpm dev --port 4395'],
      ['app', 'pnpm dev --port 4396'],
    ]);
  });

  it("runs each declared process after the API, without reload, from the API's folder", () => {
    const root = product('apps/api/src/server.ts', 'apps/api/src/jobs.ts', 'apps/app/package.json');
    expect(names(root, [{ name: 'jobs', entry: 'src/jobs.ts' }])).toEqual([
      ['api', 'pnpm exec tsx watch --env-file-if-exists=.env apps/api/src/server.ts'],
      ['jobs', 'pnpm exec tsx --env-file-if-exists=.env apps/api/src/jobs.ts'],
      ['app', 'pnpm dev --port 4396'],
    ]);
    const flat = product('src/server.ts', 'src/jobs.ts', 'src/jobs/worker.ts');
    expect(
      names(flat, [
        { name: 'jobs', entry: 'src/jobs.ts' },
        { name: 'worker', entry: 'src\\jobs\\worker.ts' },
      ]),
    ).toEqual([
      ['api', 'pnpm exec tsx watch --env-file-if-exists=.env src/server.ts'],
      ['jobs', 'pnpm exec tsx --env-file-if-exists=.env src/jobs.ts'],
      ['worker', 'pnpm exec tsx --env-file-if-exists=.env src/jobs/worker.ts'],
    ]);
  });

  it('runs nothing for a feature by itself: an entry runs only when declared', () => {
    const root = product('src/server.ts', 'src/jobs.ts');
    expect(names(root).map(([name]) => name)).toEqual(['api']);
    expect(names(root, []).map(([name]) => name)).toEqual(['api']);
  });

  it('names a declared entry that does not exist', () => {
    expect(() => names(product('src/server.ts'), [{ name: 'jobs', entry: 'src/jobs.ts' }])).toThrow(
      /process "jobs" entry src\/jobs.ts does not exist/,
    );
  });

  it('starts the admin and app on the ports in .env and tells each the API address', () => {
    const root = product(
      'apps/api/src/server.ts',
      'apps/admin/package.json',
      'apps/app/package.json',
    );
    const run = (env: ReturnType<typeof block>) =>
      Object.fromEntries(
        devProcesses(root, [], env).map(({ name, command, env }) => [name, { command, env }]),
      );
    expect(run(block(4394))).toMatchObject({
      admin: {
        command: 'pnpm dev --port 4395',
        env: { VITE_API_URL: 'http://localhost:4394', VITE_APP_URL: 'http://localhost:4396' },
      },
      app: {
        command: 'pnpm dev --port 4396',
        env: { EXPO_PUBLIC_API_URL: 'http://localhost:4394' },
      },
    });
    // A second checkout's block: its admin and app use their own ports, and call their own API.
    expect(run(block(4397))).toMatchObject({
      admin: {
        command: 'pnpm dev --port 4398',
        env: { VITE_API_URL: 'http://localhost:4397', VITE_APP_URL: 'http://localhost:4399' },
      },
      app: {
        command: 'pnpm dev --port 4399',
        env: { EXPO_PUBLIC_API_URL: 'http://localhost:4397' },
      },
    });
  });

  it('takes each port from its own address, not from the API port', () => {
    const root = product('src/server.ts', 'admin/package.json', 'app/package.json');
    const env = {
      ...block(4394),
      APE_ADMIN_URL: 'http://[::1]:4801',
      APE_APP_URL: 'http://localhost:4802',
    };
    expect(names(root, [], env).map(([, command]) => command)).toEqual([
      'pnpm exec tsx watch --env-file-if-exists=.env src/server.ts',
      'pnpm dev --port 4801',
      'pnpm dev --port 4802',
    ]);
  });

  it('asks for a port only from what it starts', () => {
    const noPort = { ...block(4394), APE_ADMIN_URL: 'http://localhost' };
    expect(() => names(product('src/server.ts', 'admin/package.json'), [], noPort)).toThrow(
      /APE_ADMIN_URL must name a port/,
    );
    expect(names(product('src/server.ts'), [], noPort)).toEqual([
      ['api', 'pnpm exec tsx watch --env-file-if-exists=.env src/server.ts'],
    ]);
  });
});

describe('devPorts', () => {
  it("reads the API's port, and the admin's and app's from their addresses", () => {
    expect(devPorts(block(4394))).toEqual({ api: 4394, admin: 4395, app: 4396 });
    expect(devPorts(block(4397))).toEqual({ api: 4397, admin: 4398, app: 4399 });
  });
});

describe('the API address the admin and app are told', () => {
  it('must be the API port when it is on this computer', () => {
    expect(() => checkApiAddress(block(4394))).not.toThrow();
    // A copied .env where only the port changed would send the admin to the other checkout's API.
    const copied = { ...block(4394), APE_API_URL: 'http://localhost:4300' };
    expect(() => checkApiAddress(copied)).toThrow(
      /APE_API_URL \(http:\/\/localhost:4300\) is not on APE_API_PORT \(4394\)/,
    );
    for (const host of ['127.0.0.1', '[::1]']) {
      const url = `http://${host}:4300`;
      expect(() => checkApiAddress({ ...block(4394), APE_API_URL: url })).toThrow();
    }
  });

  it('is left alone when it is a tunnel or another computer', () => {
    for (const url of ['https://api.example.test', 'http://192.0.2.7:9000']) {
      expect(() => checkApiAddress({ ...block(4394), APE_API_URL: url })).not.toThrow();
    }
  });
});

describe("ape dev: Expo's cache", () => {
  /** The app with `@buffcore/ui` installed at `version`. */
  const install = (root: string, version: string) => {
    const pkg = join(root, 'apps/app/node_modules/@buffcore/ui');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@buffcore/ui', version }));
  };

  it('is cleared once after the @buffcore/* packages change, then not again', () => {
    const root = product('apps/api/src/server.ts', 'apps/app/package.json');
    const app = join(root, 'apps/app');
    install(root, '0.7.0');
    expect(clearExpoCache(root, app)).toBe(true); // the first start: nothing recorded
    expect(clearExpoCache(root, app)).toBe(false);
    install(root, '0.7.2');
    expect(clearExpoCache(root, app)).toBe(true);
    expect(clearExpoCache(root, app)).toBe(false);
  });

  it('starts only the app with --clear when told to', () => {
    const root = product(
      'apps/api/src/server.ts',
      'apps/admin/package.json',
      'apps/app/package.json',
    );
    const commands = Object.fromEntries(
      devProcesses(root, [], block(4394), true).map((p) => [p.name, p.command]),
    );
    expect(commands.app).toBe('pnpm dev --port 4396 --clear');
    expect(commands.admin).toBe('pnpm dev --port 4395');
  });
});

it('F116 terminal dev normalizes the localhost alias of the default studio listener', () => {
  const root = product('app/package.json');
  writeFileSync(join(root, 'app', '.env.local'), 'EXPO_PUBLIC_STUDIO_ORIGIN=http://localhost:4404');
  const app = devProcesses(root, [], block(4394)).find((entry) => entry.name === 'app');
  expect(app?.env?.EXPO_PUBLIC_STUDIO_ORIGIN).toBe('http://127.0.0.1:4404');
});
