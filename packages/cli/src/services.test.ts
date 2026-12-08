import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ContainerProcess, ProductProcess } from '@buffcore/config';
import { Command } from 'commander';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { create } from './commands/create.ts';
import {
  composeArgs,
  containersFile,
  devProcesses,
  externalServices,
  servicesUp,
} from './commands/dev.ts';
import { containerServices, devCompose } from './commands/services/compose.ts';
import { addServicesCommand } from './commands/services/index.ts';
import { serviceLines, servicesOf } from './commands/services/list.ts';

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const PINNED = `python:3.13.9-alpine@sha256:${'a'.repeat(64)}`;
const counter: ContainerProcess = {
  name: 'counter',
  build: 'services/counter',
  port: 4410,
  health: ['python', '-c', 'import urllib.request as u; u.urlopen("http://127.0.0.1:4410/health")'],
  volume: '/data',
  size: { cpus: 0.25, memoryMb: 128 },
};
const cache: ContainerProcess = {
  name: 'cache',
  image: PINNED,
  health: ['true'],
  size: { cpus: 0.5, memoryMb: 64 },
  count: 2,
};
const processes: ProductProcess[] = [
  { name: 'worker', entry: 'src/worker.ts', count: 3 },
  counter,
  cache,
];

/** A product folder: its Docker services file, the API, a worker and a container's Dockerfile. */
function product(): string {
  const root = mkdtempSync(join(tmpdir(), 'ape-services-'));
  dirs.push(root);
  for (const file of [
    'infra/docker/compose.yml',
    'src/server.ts',
    'src/worker.ts',
    'services/counter/Dockerfile',
  ]) {
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), '');
  }
  return root;
}

describe('the containers as Compose services', () => {
  it('in development: built from its folder, on 127.0.0.1, within its size, its volume named', () => {
    const text = devCompose('shop', processes, 'C:\\work\\shop') as string;
    expect(text).toContain(`  counter:
    build: "C:/work/shop/services/counter"
    ports: ["127.0.0.1:4410:4410"]
    volumes: ["counter:/data"]
    healthcheck:
      test: ["CMD", "python", "-c", "import urllib.request as u; u.urlopen(\\"http://127.0.0.1:4410/health\\")"]
      interval: 5s
      start_period: 60s
      retries: 3
    cpus: 0.25
    mem_limit: 128m
`);
    expect(text).toContain(`  cache:\n    image: "${PINNED}"\n    healthcheck:`);
    expect(text).toContain('volumes:\n  counter:\n    name: shop-counter\n');
    // One copy each in development, no restart, nothing the server alone needs.
    expect(text).not.toMatch(/scale|restart|pull_policy|<<:/);
    expect(devCompose('shop', [{ name: 'worker', entry: 'src/worker.ts' }], '/x')).toBeNull();
    expect(devCompose('shop', undefined, '/x')).toBeNull();
  });

  it('on a server: the image deploy loads (never pulled) or the pinned one, restarted, scaled', () => {
    const { services, volumes } = containerServices('shop', processes, 'server');
    expect(services[0]).toContain(
      '  counter:\n    <<: [*logs, *stop]\n    image: shop-counter\n    pull_policy: never\n    ports: ["127.0.0.1:4410:4410"]',
    );
    expect(services[0]).toContain('    restart: unless-stopped');
    expect(services[0]).not.toContain('scale');
    expect(services[1]).toContain(`    image: "${PINNED}"\n`);
    expect(services[1]).toContain('    scale: 2\n    restart: unless-stopped');
    expect(services[1]).not.toContain('pull_policy');
    expect(volumes).toEqual(['  counter:\n    name: shop-counter']);
  });
});

describe('ape dev with containers', () => {
  it("shows each container's output beside the processes, from the same Compose project", () => {
    const root = product();
    const env = {
      APE_ENV: 'development' as const,
      APE_API_PORT: 4394,
      APE_API_URL: 'http://localhost:4394',
      APE_ADMIN_URL: 'http://localhost:4395',
      APE_APP_URL: 'http://localhost:4396',
    };
    const run = devProcesses(root, processes, env);
    expect(run.map((p) => p.name)).toEqual(['api', 'worker', 'counter', 'cache']);
    const files = composeArgs(root, true);
    expect(files).toEqual([
      'compose',
      '-f',
      join(root, 'infra', 'docker', 'compose.yml'),
      '-f',
      containersFile(root),
    ]);
    expect(run[2]?.command).toBe(
      `docker compose -f "${files[2]}" -f "${files[4]}" logs --follow --no-log-prefix --tail 20 counter`,
    );
    expect(composeArgs(root, false)).toEqual(files.slice(0, 3));
    rmSync(join(root, 'services'), { recursive: true });
    expect(() => devProcesses(root, processes, env)).toThrow(
      'buffcore.config.ts: process "counter" has no services/counter/Dockerfile',
    );
  });
});

describe('the CI a product made with ape create runs', () => {
  it('starts the Docker services and the declared containers with ape services up, before any check', async () => {
    const target = mkdtempSync(join(tmpdir(), 'ape-ci-'));
    dirs.push(target);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(target);
    try {
      await create('shop', { here: true, block: '47' });
    } finally {
      cwd.mockRestore();
      vi.mocked(console.log).mockRestore();
    }
    const read = (path: string) => readFileSync(join(target, path), 'utf8');
    const ci = parse(read('.github/workflows/ci.yml')).jobs.verify;
    // No service containers of GitHub's own: the product's one declaration says what runs.
    expect(ci.services).toBeUndefined();
    const runs: string[] = ci.steps.flatMap((step: { run?: string }) => step.run ?? []);
    expect(runs[0]).toBe('pnpm install --frozen-lockfile');
    expect(runs[1]).toBe('pnpm ape services up');
    // The quick check (lint, and the typecheck and tests of what changed since the base) runs,
    // then (on a change branch) the change's checks and trailers (AO7). The full check runs only
    // before a deployment.
    expect(runs).toContain('pnpm check');
    expect(runs.filter((run) => /pnpm (lint|typecheck|test|verify)$/.test(run))).toEqual([]);
    expect(ci.env.TURBO_SCM_BASE).toBe(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a literal GitHub Actions expression.
      "${{ github.ref == 'refs/heads/main' && github.event.before || 'origin/main' }}",
    );
    expect(runs.indexOf('pnpm check')).toBeLessThan(
      runs.findIndex((run) => run.includes('ape change --check')),
    );
    // The addresses CI's checks use are the ones the services file publishes.
    const compose = parse(read('infra/docker/compose.yml')).services;
    for (const name of ['postgres', 'redis', 'rustfs'])
      expect(compose[name].restart).toBe('unless-stopped');
    expect(compose.postgres.ports).toEqual(['127.0.0.1:4732:5432']);
    expect(compose.redis.ports).toEqual(['127.0.0.1:4779:6379']);
    expect(ci.env.DATABASE_URL).toBe('postgres://shop:shop-dev@localhost:4732/shop');
    expect(ci.env.REDIS_URL).toBe('redis://localhost:4779');
    expect(JSON.parse(read('package.json')).scripts['services:up']).toBe('ape services up');
  });
});

describe('ape services', () => {
  it('lists the API and every declared process, sized, with the totals per environment', () => {
    const listed = servicesOf({ processes });
    expect(listed.processes).toEqual([
      {
        name: 'api',
        kind: 'node',
        from: 'src/server.ts',
        size: { cpus: 0.5, memoryMb: 512 },
        sizeFrom: 'default',
        count: 1,
        port: null,
        volume: null,
      },
      {
        name: 'worker',
        kind: 'node',
        from: 'src/worker.ts',
        size: { cpus: 0.5, memoryMb: 512 },
        sizeFrom: 'default',
        count: 3,
        port: null,
        volume: null,
      },
      {
        name: 'counter',
        kind: 'container',
        from: 'services/counter',
        size: { cpus: 0.25, memoryMb: 128 },
        sizeFrom: 'declared',
        count: 1,
        port: 4410,
        volume: '/data',
      },
      expect.objectContaining({ name: 'cache', from: PINNED, count: 2, port: null }),
    ]);
    expect(listed.totals).toEqual({
      development: { instances: 4, cpus: 1.75, memoryMb: 1216 },
      production: { instances: 7, cpus: 3.25, memoryMb: 2304 },
    });
    expect(servicesOf({}).totals.production).toEqual({ instances: 1, cpus: 0.5, memoryMb: 512 });
  });

  it('says it in columns, marking an estimate, and in JSON for tools', async () => {
    const lines = serviceLines(servicesOf({ processes: processes.slice(0, 2) }));
    expect(lines[0]).toBe('api      node       src/server.ts     0.5 CPU, 512 MB (estimate)  ×1');
    expect(lines[2]).toMatch(
      /^counter {2}container {2}services\/counter {2}0\.25 CPU, 128 MB +×1 {2}127\.0\.0\.1:4410, volume \/data$/,
    );
    expect(lines.slice(-3)).toEqual([
      'Development and CI: 3 running, 1.25 CPU, 1,152 MB',
      'Production: 5 running, 2.25 CPU, 2,176 MB',
      'Postgres, Redis and the bucket are not counted. An estimate is not a limit: declare a size to set one.',
    ]);
    // The playground: its API and worker.
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const program = new Command('ape').exitOverride();
    addServicesCommand(program);
    await program.parseAsync(['services', '--json'], { from: 'user' });
    const json = JSON.parse(String(out.mock.calls[0]?.[0]));
    out.mockRestore();
    expect(process.exitCode).toBe(0);
    expect(Object.keys(json)).toEqual(['ok', 'processes', 'totals']);
    expect(json.processes.map((p: { name: string }) => p.name)).toEqual(['api', 'worker']);
    expect(Object.keys(json.totals)).toEqual(['development', 'production']);
  });
});

describe('ape dev with the stores elsewhere (APE_DEV_SERVICES=external)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('starts no Docker and says so in one line', async () => {
    vi.stubEnv('APE_DEV_SERVICES', 'external');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    // No Docker services file here: starting Docker would throw.
    const root = mkdtempSync(join(tmpdir(), 'ape-external-'));
    dirs.push(root);
    const worker = { name: 'worker', entry: 'src/worker.ts' };
    await expect(servicesUp(root, { name: 'shop', processes: [worker] })).resolves.toBe(false);
    expect(log.mock.calls).toEqual([
      [
        'APE_DEV_SERVICES=external: Docker not started; Postgres, Redis and storage are the ones the environment names.',
      ],
    ]);
    expect(existsSync(containersFile(root))).toBe(false);
  });

  it('refuses a product that declares containers, naming them', async () => {
    vi.stubEnv('APE_DEV_SERVICES', 'external');
    await expect(servicesUp(product(), { name: 'shop', processes })).rejects.toThrow(
      'APE_DEV_SERVICES=external starts no Docker, but buffcore.config.ts declares containers, which only Docker runs: counter, cache. Run this product where Docker runs.',
    );
  });

  it('takes docker (the default) or external, and refuses any other value, naming both', async () => {
    expect(['', 'docker', 'external'].map((v) => externalServices(v))).toEqual([
      false,
      false,
      true,
    ]);
    vi.stubEnv('APE_DEV_SERVICES', 'none');
    await expect(servicesUp(product(), { name: 'shop', processes })).rejects.toThrow(
      'APE_DEV_SERVICES is "none": use docker (the default: Postgres, Redis and storage in Docker) or external (no Docker: the ones the environment names).',
    );
  });
});
