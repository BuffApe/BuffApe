import { createOrm, diffSql, type MigrationSet, migrateDown, migrateUp } from '@buffcore/db';
import { createTestDatabase } from '@buffcore/db/testing';
import { expect, it } from 'vitest';
import affiliates from './server.ts';

it('round-trips affiliates up → down → up without schema drift', async () => {
  const db = await createTestDatabase();
  const orm = await createOrm({ url: db.url, entities: affiliates.entities as never });
  const sets: MigrationSet[] = [
    { module: 'affiliates', scope: 'app', migrations: affiliates.migrations ?? [] },
  ];
  try {
    const em = orm.em.fork();
    expect(await migrateUp(em, sets)).toEqual(['affiliates/0001-init']);
    expect(await migrateDown(em, sets)).toBe('affiliates/0001-init');
    expect(
      await em.execute("select tablename from pg_tables where tablename like 'affiliates_%'"),
    ).toEqual([]);
    expect(await migrateUp(em, sets)).toEqual(['affiliates/0001-init']);
    expect((await diffSql(orm)).up).toBe('');
    const indexes = await em.execute<{ indexname: string }[]>(
      "select indexname from pg_indexes where indexname = 'affiliates_ledger_paid_unique'",
    );
    expect(indexes).toHaveLength(1);
  } finally {
    await orm.close();
    await db.drop();
  }
});
