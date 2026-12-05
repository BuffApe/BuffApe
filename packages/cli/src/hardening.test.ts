import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { checkStack } from './commands/server/deploy.ts';
import { parseState, stateScript } from './commands/server/deploy-script.ts';
import { composeFile, hardeningMark, type ServerPlan } from './commands/server/files.ts';
import { settingsFor } from './commands/server/setup.ts';

const plan: ServerPlan = {
  name: 'shop',
  address: 'shop.example.test',
  tls: 'letsencrypt',
  images: { postgres: 'pgvector/pgvector:0.8.7-pg18', redis: 'redis:8.8.3-alpine' },
  services: [
    { name: 'api', entry: 'apps/api/src/server.ts' },
    { name: 'worker', entry: 'apps/api/src/worker.ts' },
  ],
  containers: [
    {
      name: 'counter',
      build: 'services/counter',
      health: ['true'],
      size: { cpus: 1, memoryMb: 64 },
    },
  ],
};
const PRODUCT = ['api', 'worker', 'counter', 'ape'];
const services = (compose: string) =>
  (parse(compose, { merge: true }) as { services: Record<string, Record<string, unknown>> })
    .services;

const dirs: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-hardening-'));
  dirs.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('core dumps on a server', () => {
  it('are off for the API and every declared process by default', () => {
    const all = services(composeFile(plan));
    for (const name of PRODUCT) expect(all[name]?.ulimits, name).toEqual({ core: 0 });
    // Postgres, Redis and Caddy are not the product's: they keep their own.
    expect(all.postgres?.ulimits).toBeUndefined();
  });

  it('are kept when the product turns them on', () => {
    const compose = composeFile({ ...plan, hardening: { coreDumps: true } });
    expect(compose).not.toContain('ulimits');
    for (const name of PRODUCT) expect(services(compose)[name]?.ulimits).toBeUndefined();
  });
});

describe("Node's debugging and dump options on a server", () => {
  it('each service imports the refusal before its entry when the product turns it on', () => {
    const all = services(composeFile({ ...plan, hardening: { refuseDebugOptions: true } }));
    for (const name of ['api', 'worker']) {
      const [node, sigusr1, guard, entry] = (all[name]?.command ?? []) as string[];
      expect([node, sigusr1, entry]).toEqual([
        'node',
        '--disable-sigusr1',
        `apps/api/src/${name === 'api' ? 'server' : name}.ts`,
      ]);
      expect(guard).toMatch(/^--import=data:text\/javascript,/);
    }
  });

  it('nothing changes with the setting off', () => {
    expect(services(composeFile(plan)).api?.command).toEqual(['node', 'apps/api/src/server.ts']);
    expect(composeFile({ ...plan, hardening: { refuseDebugOptions: false } })).toBe(
      composeFile(plan),
    );
  });

  it("the compose file's command refuses a real node given an option in NODE_OPTIONS", () => {
    const [, sigusr1, guard] = (services(
      composeFile({ ...plan, hardening: { refuseDebugOptions: true } }),
    ).api?.command ?? []) as string[];
    for (const options of ['--report-on-signal', '--in"spect"=127.0.0.1:0']) {
      const result = spawnSync(
        process.execPath,
        [sigusr1 as string, guard as string, '-e', "console.log('the entry ran')"],
        { encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: options }, timeout: 20_000 },
      );
      expect(result.status, options).toBe(1);
      expect(result.stdout).not.toContain('the entry ran');
      expect(result.stderr).toContain(`(${options}`);
    }
  });

  it('setup refuses a settings file whose NODE_OPTIONS carries any of them, before writing anything', () => {
    const hardened = { ...plan, hardening: { refuseDebugOptions: true } };
    for (const options of ['--inspect-brk=0', '--report-on-signal', '--report"-on-signal"']) {
      const path = join(tempDir(), 'production.env');
      writeFileSync(path, `NODE_OPTIONS='${options}'\n`);
      expect(() => settingsFor(path, hardened)).toThrow(`(${options})`);
      // Off, it goes on to the settings' own checks (here, the missing bucket).
      expect(() => settingsFor(path, plan)).toThrow('bucket');
    }
  });

  it("a real ape dev start refuses .env's --inspect-brk=0 before any node starts: no port", () => {
    const root = tempDir();
    writeFileSync(join(root, '.env'), 'NODE_OPTIONS=--inspect-brk=0\n');
    const dev = pathToFileURL(join(import.meta.dirname, 'commands', 'dev.ts')).href;
    const env =
      "{ APE_ENV: 'development', APE_API_PORT: 4394, APE_API_URL: 'http://localhost:4394', APE_ADMIN_URL: 'http://localhost:4395', APE_APP_URL: 'http://localhost:4396' }";
    const start = (hardening: string) =>
      spawnSync(
        process.execPath,
        [
          '--import=tsx',
          '--input-type=module',
          '-e',
          `const { devProcesses } = await import(${JSON.stringify(dev)});
const run = devProcesses(${JSON.stringify(root)}, [], ${env}, false, ${hardening});
console.log(run.map((p) => p.name).join(' '));`,
        ],
        {
          cwd: import.meta.dirname,
          encoding: 'utf8',
          env: { ...process.env, NODE_OPTIONS: '' },
          timeout: 60_000,
        },
      );
    const refused = start('{ refuseDebugOptions: true }');
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toContain(".env's NODE_OPTIONS");
    expect(refused.stderr).toContain('(--inspect-brk=0)');
    expect(refused.stderr).not.toContain('Debugger listening');
    expect(refused.stdout).not.toContain('api');
    // Off, the same start goes on to the API's command.
    expect(start('undefined').stdout).toContain('api');
  }, 120_000);
});

describe('ape deploy and the hardening the compose file was written for', () => {
  const state = (hardening?: string) => ({ services: ['api', 'caddy'], hardening });
  it('goes on when they match', () => {
    expect(() => checkStack({}, state(hardeningMark(undefined)), 'ape@host')).not.toThrow();
    const on = { refuseDebugOptions: true };
    expect(() => checkStack({ hardening: on }, state(hardeningMark(on)), 'ape@host')).not.toThrow();
    expect(composeFile({ ...plan, hardening: on })).toContain(
      `\n# ape.hardening: ${hardeningMark(on)}\n`,
    );
  });

  it('refuses a file from before hardening, or for other settings, pointing to setup', () => {
    expect(() => checkStack({}, state(''), 'ape@host')).toThrow(
      "ape@host's compose file was written for a BuffCore without hardening, and buffcore.config.ts now asks for refuseDebugOptions=false coreDumps=false: run ape server setup there again",
    );
    expect(() =>
      checkStack(
        { hardening: { refuseDebugOptions: true } },
        state(hardeningMark(undefined)),
        'ape@host',
      ),
    ).toThrow('run ape server setup there again');
  });

  it('reads the mark from the server, and nothing when Compose could not read the file', () => {
    const lines =
      'api=https://shop.example.test\nservices=api caddy\nhardening=refuseDebugOptions=true coreDumps=false\n';
    expect(parseState(lines, 'ape@host', 'shop').hardening).toBe(
      'refuseDebugOptions=true coreDumps=false',
    );
    expect(stateScript('shop')).toContain("sed -n 's/^# ape.hardening: /hardening=/p' compose.yml");
    expect(
      parseState('api=https://shop.example.test\n', 'ape@host', 'shop').hardening,
    ).toBeUndefined();
  });
});
