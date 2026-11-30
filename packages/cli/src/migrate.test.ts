import { createOrm, defineMigration, type MigrationSet, migrationStatus } from '@buffcore/db';
import { createTestDatabase } from '@buffcore/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

let orm: Awaited<ReturnType<typeof createOrm>>;
let drop: () => Promise<void>;
const env = { APE_ENV: 'development' };
const table = (name: string) =>
  defineMigration({ name, up: `create table ${name} (id int)`, down: `drop table ${name}` });
const sets: MigrationSet[] = [
  { module: 'core', scope: 'buffcore', migrations: [table('m_core')] },
  { module: 'notes', scope: 'app', migrations: [table('m_one'), table('m_two')] },
];

const seeded: string[] = [];
const seedSets = () => [
  { module: 'notes', seeds: { minimal: async () => void seeded.push('notes') } },
];

vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  openApp: async () => ({ orm, env, migrationSets: () => sets, seedSets, close: async () => {} }),
}));

const { migrate, seed } = await import('./commands/db.ts');
const applied = async () =>
  (await migrationStatus(orm.em.fork(), sets)).filter((m) => m.applied).map((m) => m.id);

beforeAll(async () => {
  const db = await createTestDatabase();
  drop = db.drop;
  orm = await createOrm({ url: db.url, entities: [] });
});
afterAll(async () => {
  await orm.close();
  await drop();
});

describe('ape migrate', () => {
  it('goes up, down one, down all and up again: the round trip CI runs', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await migrate('up');
    expect(await applied()).toEqual(['core/m_core', 'notes/m_one', 'notes/m_two']);
    await migrate('down');
    expect(await applied()).toEqual(['core/m_core', 'notes/m_one']);
    await migrate('down', { all: true });
    expect(await applied()).toEqual([]);
    expect(log).toHaveBeenLastCalledWith('Reverted:\n  notes/m_one\n  core/m_core');
    await migrate('down', { all: true });
    expect(log).toHaveBeenLastCalledWith('Nothing to revert.');
    await migrate('up');
    expect(await applied()).toHaveLength(3);
    log.mockRestore();
  });

  it('refuses to go down outside development', async () => {
    env.APE_ENV = 'production';
    await expect(migrate('down', { all: true })).rejects.toThrow(/only in development/);
    env.APE_ENV = 'development';
  });
});

describe('ape seed', () => {
  it('loads sample data in development and staging, never in production, and resets only in development', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    env.APE_ENV = 'staging';
    await seed('minimal', {});
    expect(seeded).toEqual(['notes']);
    await expect(seed('minimal', { reset: true })).rejects.toThrow(
      /ape seed --reset runs only in development \(APE_ENV is staging\)/,
    );
    env.APE_ENV = 'production';
    await expect(seed('minimal', {})).rejects.toThrow(/ape seed runs only in development/);
    expect(seeded).toEqual(['notes']);
    env.APE_ENV = 'development';
    log.mockRestore();
  });
});
