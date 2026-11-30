import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { coreEnvSchema, defineEnv } from '@buffcore/config';
import {
  createMigrationFile,
  defineEntity,
  describeMigrationSchema,
  p,
  writeMigrationFile,
} from '@buffcore/db';
import { createTestDatabase, testService } from '@buffcore/db/testing';
import { type App, createApp } from '@buffcore/server';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { generateTurnSql } from './commands/migrate-create-database.ts';
import { migrationRequest } from './commands/migrate-create-protocol.ts';
import { loadComposition } from './project.ts';

const composition = await loadComposition(resolve('../../apps/playground'));
const modules = composition.modules.filter((module) => module.migrations?.length);
const AutomationFixture = defineEntity({
  name: 'AutomationParityFixture',
  tableName: 'automation_parity_fixture',
  properties: { id: p.integer().primary() },
});
const folder = mkdtempSync(join(tmpdir(), 'buffcore-migration-schema-'));
const database = testService('DATABASE_URL');
let app: App;
let drop: (() => Promise<void>) | undefined;

beforeAll(async () => {
  const db = await createTestDatabase(database);
  drop = db.drop;
  app = await createApp({
    ...composition,
    env: defineEnv(coreEnvSchema, {
      APE_ENV: 'test',
      DATABASE_URL: db.url,
      REDIS_URL: testService('REDIS_URL'),
      APE_AUTH_SECRET: 'fixture-'.repeat(5),
      APE_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
    }),
  });
});

afterAll(async () => {
  try {
    await app?.close();
    await drop?.();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

it('accounts for every migration set, including the kernel ledger', () => {
  expect(dirname(folder)).toBe(resolve(tmpdir()));
  expect(app.migrationSets().map((set) => set.module)).toEqual([
    'kernel',
    ...modules.map((module) => module.key),
  ]);
  for (const set of app.migrationSets()) {
    expect(
      set.migrations.every(({ up, down }) => typeof up === 'string' && typeof down === 'string'),
    ).toBe(true);
  }
});

it.each(modules)(
  'matches the connected generator for $key',
  async ({ key, entities: current = [] }) => {
    const set = app.migrationSets().find((item) => item.module === key);
    if (!set) throw new Error(`Missing migration set ${key}`);
    const migrations = set.migrations.slice(0, -1);
    // Automation's last migration only moves data and drops a table it no longer maps.
    const entities = key === 'automation' ? [...current, AutomationFixture] : current;
    const name = 'schema parity';
    const { target } = migrationRequest.parse(
      JSON.parse(
        JSON.stringify({
          root: folder,
          dir: 'migrations',
          name,
          module: key,
          locale: 'en',
          migrations,
          target: await describeMigrationSchema(entities as never),
        }),
      ),
    );
    const connected = () =>
      createMigrationFile({
        dir: join(folder, key, 'connected'),
        module: key,
        name,
        entities: entities as never,
        migrations,
        adminUrl: database,
      });
    const direct = await connected();
    const sql = await generateTurnSql(database, key, migrations, target);
    const studio = await writeMigrationFile(join(folder, key, 'studio'), name, sql);
    expect(direct).toBeDefined();
    expect(studio).toBeDefined();
    if (!direct || !studio) throw new Error(`Missing generated migration for ${key}`);
    expect(readFileSync(studio, 'utf8')).toBe(readFileSync(direct, 'utf8'));
  },
);
