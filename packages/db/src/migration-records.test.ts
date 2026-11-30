import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  checkDeclaredMigrations,
  MigrationNumberClash,
  type MigrationSet,
  migrateUp,
  migrationReport,
  type migrationStatus,
} from './index.ts';
import { createOrm } from './orm.ts';
import { createTestDatabase } from './testing.ts';

const migration = (name: string) => ({ name, up: '', down: '' });
const declared = (module: string, ...names: string[]) => ({
  module,
  migrations: names.map(migration),
});

it('preserves the public migration parameters and status row keys', () => {
  expectTypeOf<Parameters<typeof checkDeclaredMigrations>>().toEqualTypeOf<
    [readonly MigrationSet[]]
  >();
  expectTypeOf<Awaited<ReturnType<typeof migrationStatus>>[number]>().toEqualTypeOf<{
    id: string;
    applied: boolean;
  }>();
});

describe('numbered migration claims on main', () => {
  const main = [declared('contacts', '0008-kind', '0010-email')];

  it('names the migration with the number already in use', () => {
    expect(() => checkDeclaredMigrations([declared('contacts', '0008-address')], main)).toThrow(
      new MigrationNumberClash('contacts/0008-kind'),
    );
  });

  it('accepts existing names, gaps, unnumbered names and claims by other modules', () => {
    expect(() =>
      checkDeclaredMigrations(
        [
          declared('contacts', '0008-kind', '0009-address', 'initial'),
          declared('people', '0010-add'),
        ],
        main,
      ),
    ).not.toThrow();
  });
});

it('reads both migration ledgers without creating or upgrading them', async () => {
  const db = await createTestDatabase();
  const orm = await createOrm({ url: db.url, entities: [] });
  const core: MigrationSet = { ...declared('contacts', '0008-kind'), scope: 'buffcore' };
  const app: MigrationSet = { ...declared('contacts', '0008-kind'), scope: 'app' };
  try {
    const em = orm.em.fork();
    const report = (...sets: MigrationSet[]) => migrationReport(em, sets);
    const id = 'contacts/0008-kind';
    expect(await report(core)).toEqual({ rows: [{ id, applied: false }], missing: [] });
    await migrateUp(em, [core, app]);
    expect(await report(core, app)).toEqual({
      rows: [
        { id, applied: true },
        { id, applied: true },
      ],
      missing: [],
    });
    await em.execute('alter table buffcore_migrations rename to mata_migrations');
    expect(await report(app)).toEqual({ rows: [{ id, applied: true }], missing: [id] });
    expect(await em.execute("select to_regclass('buffcore_migrations') as core")).toEqual([
      { core: null },
    ]);
  } finally {
    await orm.close();
    await db.drop();
  }
}, 120_000);
