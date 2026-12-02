import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  addChangeCommand,
  type ChangeOptions,
  changeResult,
  type ManifestView,
  probesServices,
} from './commands/change.ts';

const root = mkdtempSync(join(tmpdir(), 'buffcore-change-probe-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
afterEach(() => vi.unstubAllEnvs());

const manifest: ManifestView = {
  modules: [],
  screens: { app: [], admin: [] },
  services: { processes: [] },
};
const load = async () => manifest;

/** A port nothing listens on: bound once, then closed. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (!address || typeof address === 'string') throw new Error('no port');
  return address.port;
}

/** A product whose example settings name a Postgres and a Redis that never answer. */
async function silentServices(): Promise<string> {
  const dir = mkdtempSync(join(root, 'p-'));
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  mkdirSync(join(dir, 'plan', 'changes'), { recursive: true });
  const [db, cache] = [await closedPort(), await closedPort()];
  const database = `postgres://fixture:fixture@127.0.0.1:${db}/fixture`;
  const redis = `redis://127.0.0.1:${cache}`;
  writeFileSync(
    join(dir, '.env.example'),
    `DATABASE_URL=${database}
REDIS_URL=${redis}
`,
  );
  // A machine whose own settings name running services (a CI job, a dev box) must not answer here.
  vi.stubEnv('DATABASE_URL', database);
  vi.stubEnv('REDIS_URL', redis);
  vi.stubEnv('APE_S3_ENDPOINT', `http://127.0.0.1:${await closedPort()}`);
  writeFileSync(
    join(dir, 'plan', 'changes', 'C-001-sealed.md'),
    '---\nid: C-001\ntitle: Sealed\nmilestone: M1\ntype: feature\ntouches: {}\ndoneWhen:\n  - node -e "process.exit(0)"\n---\n\nA sealed check.\n',
  );
  return dir;
}

describe('ape change --check and the services probe', () => {
  it('names the first silent service by default, before any check runs', async () => {
    const dir = await silentServices();
    const result = await changeResult('C-001', { check: true, json: true }, load, dir);
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/Postgres/);
    expect(result.checks).toBeUndefined();
  }, 30_000);

  it('reaches the checks with no services when a sealed caller turns the probe off', async () => {
    const dir = await silentServices();
    const options: ChangeOptions = { check: true, json: true, serviceProbe: false };
    const result = await changeResult('C-001', options, load, dir);
    expect(result).toMatchObject({ ok: true, checks: [{ ok: true, exitCode: 0 }] });
    expect(result.message).toBeUndefined();
  }, 30_000);

  it('takes APE_CHECK_SERVICE_PROBE=off the same way', async () => {
    const dir = await silentServices();
    vi.stubEnv('APE_CHECK_SERVICE_PROBE', 'off');
    const result = await changeResult('C-001', { check: true, json: true }, load, dir);
    expect(result).toMatchObject({ ok: true, checks: [{ ok: true, exitCode: 0 }] });
  }, 30_000);

  it('probes unless the flag or the variable says off', () => {
    expect(probesServices({}, {})).toBe(true);
    expect(probesServices({ serviceProbe: true }, { APE_CHECK_SERVICE_PROBE: 'on' })).toBe(true);
    expect(probesServices({ serviceProbe: false }, {})).toBe(false);
    expect(probesServices({}, { APE_CHECK_SERVICE_PROBE: 'OFF' })).toBe(false);
  });

  it('reads --no-service-probe from the command line, and leaves the probe on without it', async () => {
    const seen: ChangeOptions[] = [];
    const parse = async (...args: string[]) => {
      const program = new Command().exitOverride();
      addChangeCommand(program);
      const command = program.commands.find((c) => c.name() === 'change');
      command?.action((_id: string | undefined, options: ChangeOptions) => {
        seen.push(options);
      });
      await program.parseAsync(['node', 'ape', 'change', ...args]);
    };
    await parse('C-001', '--check', '--no-service-probe', '--json');
    await parse('C-001', '--check');
    expect(seen.map((o) => probesServices(o, {}))).toEqual([false, true]);
  });
});
