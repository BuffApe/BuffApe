import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { coreEnvSchema, defineEnv } from '@buffcore/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isLinkedCheckout,
  type RunAddresses,
  SnapshotRefused,
  snapshotEnvironment,
} from './commands/prototype/snapshot-env.ts';
import { snapshotServers } from './commands/prototype/snapshot-servers.ts';
import {
  fakeSurfaces,
  gitIn,
  installed,
  put,
  type WorktreeFixture,
  worktreeFixture,
} from './test/snapshot-worktree-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

let fixture: WorktreeFixture;
const addresses: RunAddresses = {
  admin: 'http://127.0.0.1:50001',
  app: 'http://127.0.0.1:50002',
  api: 'http://127.0.0.1:50003',
};
const shell = {
  PATH: process.env.PATH,
  SystemRoot: process.env.SystemRoot,
  STUDIO_MARKER: 'studio-variable-marker',
  SHELL_SECRET_MARKER: 'shell-secret-marker',
  NODE_OPTIONS: '--require=./evil.cjs',
  VITE_FROM_SHELL: 'shell-public-marker',
  APE_APP_URL: 'http://localhost:4302',
};

beforeEach(() => {
  fixture = worktreeFixture({
    ...fakeSurfaces(),
    '.env.example': [
      'APE_ENV=development',
      'DATABASE_URL=postgres://buffcore:buffcore-dev@localhost:4332/buffcore',
      'REDIS_URL=redis://localhost:4379',
      'APE_API_URL=http://localhost:4300',
      'APE_ADMIN_URL=http://localhost:4301',
      'APE_APP_URL=http://localhost:4302',
      'APE_API_PORT=4300',
      'EXPO_PUBLIC_STUDIO_ORIGIN=http://localhost:4310',
      'VITE_THEME=tracked-public-value',
      'APE_AUTH_SECRET=development-only-auth-secret-change-me-0123456789',
      'APE_AI_MODE=live',
      '',
    ].join('\n'),
  });
  put(fixture.main, '.env', 'MAIN_ENV_SECRET=main-env-secret-marker\n');
  put(fixture.linked, '.env', 'WORKTREE_ENV_SECRET=worktree-env-secret-marker\n');
  put(fixture.linked, '.env.local', 'WORKTREE_LOCAL_SECRET=worktree-local-marker\n');
});
afterEach(() => fixture.remove());

it('tells a linked worktree from the main checkout', () => {
  expect(isLinkedCheckout(fixture.linked)).toBe(true);
  expect(isLinkedCheckout(fixture.main)).toBe(false);
});

it('refuses, in one sentence, when Git fails inside a checkout: never main-like', () => {
  // A worktree whose link to its Git folder is broken: Git cannot answer, `.git` is still there.
  rmSync(join(fixture.linked, '.git'), { force: true });
  writeFileSync(join(fixture.linked, '.git'), 'gitdir: ./nowhere');
  expect(() => isLinkedCheckout(fixture.linked)).toThrow(SnapshotRefused);
  expect(() => isLinkedCheckout(fixture.linked)).toThrow(/could not say whether this is a linked/);
});

it('reads a folder under no Git as not linked', () => {
  const bare = mkdtempSync(join(tmpdir(), 'ape-bare-'));
  try {
    expect(isLinkedCheckout(bare)).toBe(false);
  } finally {
    rmSync(bare, { recursive: true, force: true });
  }
});

it('builds from the tracked example and plumbing, never from main, the studio, the shell or a .env', () => {
  const { base } = snapshotEnvironment(fixture.linked, shell);
  const text = JSON.stringify(base);
  for (const marker of [
    'main-env-secret-marker',
    'worktree-env-secret-marker',
    'worktree-local-marker',
    'studio-variable-marker',
    'shell-secret-marker',
    'shell-public-marker',
    'evil.cjs',
  ])
    expect(text).not.toContain(marker);
  expect(base.PATH).toBe(shell.PATH);
  expect(base.VITE_THEME).toBe('tracked-public-value');
  expect(base.APE_ENV).toBe('development');
  expect(base.APE_AI_MODE).toBe('fixture');
});

it('reads the tracked example from the index, not a file edited since', () => {
  put(fixture.linked, '.env.example', 'VITE_THEME=edited-after-staging\nPLANTED=planted-secret\n');
  const { base } = snapshotEnvironment(fixture.linked, shell);
  expect(base.VITE_THEME).toBe('tracked-public-value');
  expect(base.PLANTED).toBeUndefined();
  gitIn(fixture.linked, 'add', '.env.example');
  expect(snapshotEnvironment(fixture.linked, shell).base.VITE_THEME).toBe('edited-after-staging');
});

it('gives no address of its own: the example and the shell addresses are dropped', () => {
  const { base } = snapshotEnvironment(fixture.linked, shell);
  for (const key of [
    'APE_API_URL',
    'APE_ADMIN_URL',
    'APE_APP_URL',
    'APE_API_PORT',
    'EXPO_PUBLIC_STUDIO_ORIGIN',
  ])
    expect(base[key]).toBeUndefined();
});

it('points the database and Redis at a closed fixture port and makes fresh secrets per run', () => {
  const one = snapshotEnvironment(fixture.linked, shell).base;
  const two = snapshotEnvironment(fixture.linked, shell).base;
  for (const base of [one, two]) {
    expect(new URL(base.DATABASE_URL ?? '').host).toBe('127.0.0.1:9');
    expect(new URL(base.REDIS_URL ?? '').host).toBe('127.0.0.1:9');
    expect(base.APE_AUTH_SECRET).not.toContain('development-only');
    expect(base.APE_AUTH_SECRET?.length).toBeGreaterThanOrEqual(32);
    expect(Buffer.from(base.APE_ENCRYPTION_KEY ?? '', 'base64')).toHaveLength(32);
  }
  expect(one.APE_AUTH_SECRET).not.toBe(two.APE_AUTH_SECRET);
  expect(one.APE_ENCRYPTION_KEY).not.toBe(two.APE_ENCRYPTION_KEY);
});

it('passes the core validation, development only', () => {
  const env = defineEnv(coreEnvSchema, snapshotEnvironment(fixture.linked, shell).base);
  expect(env.APE_ENV).toBe('development');
});

it('gives the admin its addresses and the app the stand-in as the studio, whatever else names one', () => {
  const built = snapshotEnvironment(fixture.linked, {
    ...shell,
    EXPO_PUBLIC_STUDIO_ORIGIN: 'http://localhost:4310',
  });
  const admin = built.server('admin', addresses);
  const app = built.server('app', addresses);
  expect(admin).toMatchObject({
    VITE_API_URL: addresses.api,
    VITE_APP_URL: addresses.app,
    APE_ADMIN_URL: addresses.admin,
    APE_APP_URL: addresses.app,
    APE_API_URL: addresses.api,
  });
  expect(app).toMatchObject({
    EXPO_PUBLIC_API_URL: addresses.api,
    EXPO_PUBLIC_STUDIO_ORIGIN: addresses.admin,
  });
  expect(app.VITE_API_URL).toBeUndefined();
  expect(admin.EXPO_PUBLIC_STUDIO_ORIGIN).toBeUndefined();
  expect(built.base.EXPO_PUBLIC_STUDIO_ORIGIN).toBeUndefined();
});

describe('the servers a run starts', () => {
  const stops: (() => Promise<void> | void)[] = [];
  afterEach(async () => {
    for (const stop of stops.splice(0)) await stop();
  });

  async function run(env: NodeJS.ProcessEnv) {
    const urls = {} as Record<string, string>;
    const servers = snapshotServers(
      fixture.linked,
      snapshotEnvironment(fixture.linked, env),
      urls as never,
    );
    stops.push(() => servers.stop());
    const scene = (surface: string) => ({ key: surface, surface }) as never;
    await servers.prepare([scene('admin'), scene('app')]);
    const read = async (surface: string) =>
      (await (await fetch(`${urls[surface]}/__env`)).json()) as Record<string, string>;
    return { urls, admin: await read('admin'), app: await read('app') };
  }

  it('see no main .env value, studio variable, worktree .env value or shell variable', async () => {
    put(
      fixture.linked,
      'app/.env',
      'EXPO_PUBLIC_STUDIO_ORIGIN=http://other.test\nAPP_FILE_MARKER=app-file-marker\n',
    );
    installed(fixture.linked);
    const { admin, app } = await run({ ...shell, TEMP: process.env.TEMP });
    for (const seen of [admin, app]) {
      const text = JSON.stringify(seen);
      for (const marker of [
        'main-env-secret-marker',
        'worktree-env-secret-marker',
        'worktree-local-marker',
        'studio-variable-marker',
        'shell-secret-marker',
        'shell-public-marker',
        'evil.cjs',
      ])
        expect(text).not.toContain(marker);
      expect(seen.APE_ENV).toBe('development');
      expect(seen.APE_AI_MODE).toBe('fixture');
    }
  });

  it('give the app the run admin as its studio and the admin the run addresses', async () => {
    installed(fixture.linked);
    const { urls, admin, app } = await run({
      ...shell,
      EXPO_PUBLIC_STUDIO_ORIGIN: 'http://main.test',
    });
    expect(app.EXPO_PUBLIC_STUDIO_ORIGIN).toBe(urls.admin);
    expect(app.EXPO_PUBLIC_API_URL).toBe(urls.api);
    expect(admin.VITE_API_URL).toBe(urls.api);
    expect(admin.VITE_APP_URL).toBe(urls.app);
    expect(admin.APE_ADMIN_URL).toBe(urls.admin);
  });

  it('never connect to the development database or Redis the example names', async () => {
    const connections: string[] = [];
    const databases: Server[] = [];
    const ports: number[] = [];
    for (const name of ['database', 'redis']) {
      const server = createServer((socket) => {
        connections.push(name);
        socket.destroy();
      }).listen(0, '127.0.0.1');
      await once(server, 'listening');
      databases.push(server);
      ports.push((server.address() as { port: number }).port);
    }
    stops.push(() => {
      for (const server of databases) server.close();
    });
    put(
      fixture.linked,
      '.env.example',
      `DATABASE_URL=postgres://u:p@127.0.0.1:${ports[0]}/db
REDIS_URL=redis://127.0.0.1:${ports[1]}
VITE_THEME=x
`,
    );
    gitIn(fixture.linked, 'add', '.env.example');
    installed(fixture.linked);
    const { admin, app } = await run(shell);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(connections).toEqual([]);
    for (const seen of [admin, app]) {
      expect(new URL(seen.DATABASE_URL as string).host).toBe('127.0.0.1:9');
      expect(new URL(seen.REDIS_URL as string).host).toBe('127.0.0.1:9');
    }
  });
});

it("Expo's dotenv leaves a value already in the environment alone (measured on the real package)", () => {
  const app = join(import.meta.dirname, '..', '..', '..', 'apps', 'playground', 'app');
  const expo = dirname(createRequire(join(app, 'package.json')).resolve('expo/package.json'));
  const cli = dirname(createRequire(join(expo, 'package.json')).resolve('@expo/cli/package.json'));
  const envPackage = createRequire(join(cli, 'package.json')).resolve('@expo/env');
  const dir = mkdtempSync(join(tmpdir(), 'ape-expo-env-'));
  try {
    writeFileSync(
      join(dir, '.env'),
      'EXPO_PUBLIC_STUDIO_ORIGIN=http://other.test\nEXPO_PUBLIC_FILE_ONLY=file\n',
    );
    // Only the two names are printed: nothing else of the environment leaves the child.
    const script = `require(${JSON.stringify(envPackage)}).load(${JSON.stringify(dir)}, { silent: true, force: true });
      console.log(process.env.EXPO_PUBLIC_STUDIO_ORIGIN, process.env.EXPO_PUBLIC_FILE_ONLY)`;
    const out = execFileSync(process.execPath, ['-e', script], {
      encoding: 'utf8',
      env: { ...process.env, EXPO_PUBLIC_STUDIO_ORIGIN: 'http://own.test' },
    });
    expect(out.trim()).toBe('http://own.test file');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
