import {
  createOrm,
  type MigrationSet,
  migrateUp,
  migrationPackages,
  type SeedSet,
} from '@buffcore/db';
import { createTestDatabase } from '@buffcore/db/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { migrate } from './commands/db.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const change: MigrationSet = {
  module: 'contacts',
  scope: 'app',
  migrations: [
    {
      name: '0008-address',
      up: 'create table contacts_address (id int)',
      down: 'drop table contacts_address',
    },
  ],
};
const env = { APE_ENV: 'development', DATABASE_URL: '' };
let sets: MigrationSet[];
let seeds: SeedSet[];
let db: Awaited<ReturnType<typeof createTestDatabase>> | undefined;
let writer: Awaited<ReturnType<typeof createOrm>> | undefined;
let reader: Awaited<ReturnType<typeof createOrm>> | undefined;

vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  openApp: async () => ({
    orm: reader,
    env,
    migrationSets: () => sets,
    seedSets: () => seeds,
    close: async () => {},
  }),
}));

beforeEach(async () => {
  vi.stubEnv('LC_ALL', 'en');
  env.APE_ENV = 'development';
  sets = [];
  seeds = [{ module: 'contacts', seeds: { minimal: async () => {} } }];
  db = await createTestDatabase();
  await connect(db.url);
});

async function connect(url: string) {
  env.DATABASE_URL = url;
  writer = await createOrm({ url, entities: [] });
  reader = await createOrm({ url, entities: [], poolMax: 1 });
  const connection = reader.em.fork();
  await connection.execute('set default_transaction_read_only = on');
  expect(await connection.execute('show default_transaction_read_only')).toEqual([
    { default_transaction_read_only: 'on' },
  ]);
}

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await reader?.close();
  await writer?.close();
  await db?.drop();
});

const em = () => {
  if (!writer) throw new Error('Missing test database');
  return writer.em.fork();
};

async function status() {
  const exit = process.exitCode;
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    await migrate('status');
    expect(process.exitCode).toBe(exit);
    return log.mock.calls.map(([line]) => line);
  } finally {
    log.mockRestore();
  }
}

it('names an applied migration missing from the code and gives the seed reset command', async () => {
  await migrateUp(em(), [change]);
  sets = [{ ...change, migrations: [{ name: '0008-kind', up: '', down: '' }] }];
  expect(await status()).toEqual([
    '· contacts/0008-kind',
    'applied here, not in this code: contacts/0008-address',
    'Reset this development database to seed data with `pnpm ape seed --reset`.',
  ]);
  expect(await em().execute('select module, name from app_migrations')).toEqual([
    { module: 'contacts', name: '0008-address' },
  ]);
  expect(await em().execute('select id from contacts_address')).toEqual([]);
});

it('only lists the normal status when all migrations match', async () => {
  await migrateUp(em(), [change]);
  sets = [change];
  expect(await status()).toEqual(['✓ contacts/0008-address']);
});

it.each(['staging', 'production'])('asks the operator on %s', async (mode) => {
  const migrations =
    mode === 'production'
      ? [
          { module: 'kernel', scope: 'buffcore' as const, migrations: [migrationPackages] },
          { ...change, package: '@fixture/directory' },
        ]
      : [change];
  await migrateUp(em(), migrations);
  if (mode === 'production') {
    sets = migrations.slice(0, 1);
    expect(await em().execute('select package from app_migrations')).toEqual([
      { package: '@fixture/directory' },
    ]);
  }
  env.APE_ENV = mode;
  expect(await status()).toEqual([
    ...(mode === 'production' ? ['✓ kernel/0002-migration-packages'] : []),
    'applied here, not in this code: contacts/0008-address',
    'Ask the person who runs this database.',
  ]);
});

it('gives manual recovery for a custom schema even when a seed is available', async () => {
  await em().execute('create schema contacts_dev');
  await reader?.close();
  await writer?.close();
  const url = new URL(env.DATABASE_URL);
  url.searchParams.set('schema', 'contacts_dev');
  await connect(url.toString());
  await migrateUp(em(), [change]);
  expect(await em().execute('select module, name from contacts_dev.app_migrations')).toEqual([
    { module: 'contacts', name: '0008-address' },
  ]);
  expect(await status()).toEqual([
    'applied here, not in this code: contacts/0008-address',
    'Recreate this development database, then run `pnpm ape migrate`.',
  ]);
});

it('explains the manual recovery in Spanish when the product has no seed', async () => {
  await migrateUp(em(), [change]);
  vi.stubEnv('LC_ALL', 'es-ES');
  seeds = [];
  expect(await status()).toEqual([
    'aplicada aquí, ausente en este código: contacts/0008-address',
    'Vuelve a crear esta base de datos de desarrollo y ejecuta `pnpm ape migrate`.',
  ]);
});

it('can name a seed scenario when the product has no default', async () => {
  await migrateUp(em(), [change]);
  seeds = [{ module: 'contacts', seeds: { demo: async () => {} } }];
  expect(await status()).toEqual([
    'applied here, not in this code: contacts/0008-address',
    'Reset this development database to seed data with `pnpm ape seed --reset <scenario>`. Use a seed scenario from this product.',
  ]);
});

it('reads a fresh database and the old ledger without creating or renaming either ledger', async () => {
  sets = [change];
  expect(await status()).toEqual(['· contacts/0008-address']);
  expect(await em().execute("select to_regclass('app_migrations') as app")).toEqual([
    { app: null },
  ]);
  await migrateUp(em(), [{ ...change, scope: 'buffcore' }]);
  await em().execute('alter table buffcore_migrations rename to mata_migrations');
  sets = [];
  expect(await status()).toEqual([
    'applied here, not in this code: contacts/0008-address',
    'Reset this development database to seed data with `pnpm ape seed --reset`.',
  ]);
  expect(await em().execute("select to_regclass('buffcore_migrations') as core")).toEqual([
    { core: null },
  ]);
});
