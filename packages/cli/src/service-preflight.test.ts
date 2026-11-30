import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { Command } from 'commander';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { addChangeCommand } from './commands/change.ts';
import { dev } from './commands/dev.ts';

const at = vi.hoisted(() => ({
  root: '',
  linked: false,
  probes: { postgres: vi.fn(), redis: vi.fn(), storage: vi.fn() },
  buildsContainer: false,
  docker: vi.fn(),
  spawn: vi.fn(),
  check: vi.fn(),
  inventory: vi.fn(),
}));
const services = {
  DATABASE_URL: 'postgres://test:fake@127.0.0.1:4732/test',
  REDIS_URL: 'redis://[::1]:4779',
  PGSSLMODE: 'no-verify',
};
vi.mock('./commands/services/probes.ts', () => at.probes);
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: (command: string, ...args: unknown[]) =>
    (command === 'docker' ? at.docker : at.spawn)(command, ...args),
}));
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => at.root,
  loadProduct: async () => ({
    name: 'fixture',
    processes: at.buildsContainer
      ? [
          {
            name: 'worker',
            build: 'services/worker',
            health: ['true'],
            size: { cpus: 1, memoryMb: 128 },
          },
        ]
      : [],
  }),
  loadEnv: () => ({ ...services, APE_API_URL: 'http://localhost:4700', APE_API_PORT: 4700 }),
}));
vi.mock('./commands/ui/command-environment.ts', async (original) => ({
  ...(await original<typeof import('./commands/ui/command-environment.ts')>()),
  commandEnvironment: () => ({
    environment: services,
    linked: at.linked,
    hidden: [],
    redact: (text: string) => text,
  }),
}));
vi.mock('./commands/change-migrations.ts', () => ({
  currentMigrationClash: async () => undefined,
}));
vi.mock('./commands/ui/shell-check.ts', () => ({ shellCheck: at.check }));
vi.mock('./commands/inventory.ts', () => ({ loadInventory: at.inventory }));

const seed = `---
id: C-001
title: Test the product
milestone: M1
type: feature
touches: {}
doneWhen: [pnpm test]
---
Run the tests.
`;

function dockerResult(status: number, stdout = '', stderr = '') {
  at.docker.mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    });
    queueMicrotask(() => {
      child.stdout.end(stdout);
      child.stderr.end(stderr);
      child.emit('close', status);
    });
    return child;
  });
}

beforeEach(() => {
  at.linked = false;
  at.buildsContainer = false;
  for (const probe of Object.values(at.probes)) probe.mockResolvedValue(true);
  at.root = mkdtempSync(join(tmpdir(), 'ape-service-preflight-'));
  mkdirSync(join(at.root, 'plan/changes'), { recursive: true });
  mkdirSync(join(at.root, 'infra/docker'), { recursive: true });
  writeFileSync(join(at.root, 'plan/changes/C-001-test.md'), seed);
  writeFileSync(join(at.root, 'infra/docker/compose.yml'), 'services: {}\n');
  writeFileSync(join(at.root, '.env.example'), 'APE_S3_ENDPOINT=http://127.0.0.1:4790\n');
  at.inventory.mockResolvedValue({
    modules: [],
    screens: { app: [], admin: [] },
    services: { processes: [] },
  });
  at.check.mockResolvedValue({ code: 0, signal: null });
  dockerResult(0);
  at.spawn.mockImplementation(() => {
    throw new Error('The app was launched');
  });
  vi.stubEnv('LC_ALL', 'en');
  vi.stubEnv('APE_DEV_SERVICES', 'docker');
  vi.stubEnv('APE_S3_ENDPOINT', undefined);
  for (const [key, value] of Object.entries(services)) vi.stubEnv(key, value);
});

afterEach(() => {
  rmSync(at.root, { recursive: true, force: true });
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = 0;
});

it.each([
  ['postgres', 'Postgres'],
  ['redis', 'Redis'],
  ['storage', 'RustFS'],
] as const)(
  'stops ape change --check when the %s probe fails, naming %s once',
  async (probe, service) => {
    at.probes[probe].mockResolvedValue(false);
    const output = vi.spyOn(console, 'log').mockImplementation(() => {});
    const program = new Command('ape').exitOverride();
    addChangeCommand(program);
    await program.parseAsync(['change', 'C-001', '--check'], { from: 'user' });

    expect(process.exitCode).toBe(1);
    expect(output.mock.calls).toEqual([[`${service} is unreachable. Run pnpm services:up.`]]);
    expect(at.inventory).not.toHaveBeenCalled();
    expect(at.check).not.toHaveBeenCalled();
    const env = expect.objectContaining(services);
    expect(at.probes.postgres).toHaveBeenCalledWith(
      services.DATABASE_URL,
      expect.any(AbortSignal),
      env,
      at.root,
    );
    expect(at.probes.redis).toHaveBeenCalledWith(
      services.REDIS_URL,
      expect.any(AbortSignal),
      env,
      at.root,
    );
    expect(at.probes.storage).toHaveBeenCalledWith(
      'http://127.0.0.1:4790',
      expect.any(AbortSignal),
      env,
      at.root,
    );
  },
);

it('uses only the isolated check environment in a linked worktree', async () => {
  at.linked = true;
  at.probes.storage.mockResolvedValue(false);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const program = new Command('ape').exitOverride();
  addChangeCommand(program);
  await program.parseAsync(['change', 'C-001', '--check'], { from: 'user' });

  expect(at.probes.postgres).toHaveBeenCalledOnce();
  expect(at.probes.redis).toHaveBeenCalledOnce();
  expect(at.probes.storage).not.toHaveBeenCalled();
  expect(at.check).toHaveBeenCalledOnce();
});

it.each([0, 1])(
  'does not launch ape dev processes if a store is unreachable (Docker exit %d)',
  async (status) => {
    at.probes.storage.mockResolvedValue(false);
    dockerResult(status);
    // Skip the startup grace period to model a store that never opened its port.
    vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(6_000);
    await expect(dev()).rejects.toThrow('RustFS is unreachable. Run pnpm services:up.');
    expect(at.docker).toHaveBeenCalledOnce();
    expect(at.spawn).not.toHaveBeenCalled();
  },
);

it('reports an unreachable external service in Spanish without launching Docker', async () => {
  at.probes.redis.mockResolvedValue(false);
  vi.stubEnv('LC_ALL', 'es-ES');
  vi.stubEnv('APE_DEV_SERVICES', 'external');
  await expect(dev()).rejects.toThrow('No se puede conectar con Redis. Ejecuta pnpm services:up.');
  expect(at.docker).not.toHaveBeenCalled();
  expect(at.spawn).not.toHaveBeenCalled();
  expect(at.probes.storage).not.toHaveBeenCalled();
});

it('reports Docker’s build output when all stores answer', async () => {
  at.buildsContainer = true;
  const secret = 'test-only-docker-secret';
  vi.stubEnv('APE_FIXTURE_SECRET', secret);
  dockerResult(1, 'Building worker', `failed to solve: Dockerfile parse error (${secret})\n`);

  await expect(dev()).rejects.toThrow(
    /^Building worker\nfailed to solve: Dockerfile parse error \(\[redacted\]\)$/,
  );
  expect(at.docker).toHaveBeenCalledWith(
    'docker',
    expect.arrayContaining(['up', '--build']),
    expect.objectContaining({ stdio: ['ignore', 'pipe', 'pipe'] }),
  );
  for (const probe of Object.values(at.probes)) expect(probe).toHaveBeenCalledOnce();
  expect(at.spawn).not.toHaveBeenCalled();
});
