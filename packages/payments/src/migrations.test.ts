// @vitest-environment node
import { createOrm, diffSql, type MigrationSet, migrateDown, migrateUp } from '@buffcore/db';
import { createTestDatabase } from '@buffcore/db/testing';
import { expect, it } from 'vitest';
import payments from './server.ts';

it('round-trips paid lines, subscription items and usage reports without schema drift', async () => {
  const db = await createTestDatabase();
  const orm = await createOrm({ url: db.url, entities: payments.entities as never });
  const sets: MigrationSet[] = [
    { module: 'payments', scope: 'app', migrations: payments.migrations ?? [] },
  ];
  try {
    const em = orm.em.fork();
    expect(payments.migrations?.map((migration) => migration.name)).toEqual([
      '0001-init',
      '0002-paid-lines',
      '0003-subscription-items',
      '0004-metered-usage',
    ]);
    expect(await migrateUp(em, sets)).toContain('payments/0002-paid-lines');
    const [customer] = await em.execute<{ id: string; items: unknown[] }[]>(
      `insert into payments_customers (id, account_id, customer_id, plan, status)
       values (gen_random_uuid(), gen_random_uuid(), 'cus_legacy', 'plus', 'active') returning id, items`,
    );
    expect(customer?.items).toEqual([]);
    expect(
      await em.execute(
        "select column_name from information_schema.columns where table_name = 'payments_customers' and column_name = 'unnamed_items'",
      ),
    ).toEqual([]);
    expect(await migrateDown(em, sets)).toBe('payments/0004-metered-usage');
    expect(
      await em.execute(
        "select tablename from pg_tables where tablename = 'payments_usage' union all select column_name from information_schema.columns where table_name = 'payments_customers' and column_name = 'period_start'",
      ),
    ).toEqual([]);
    expect(await migrateDown(em, sets)).toBe('payments/0003-subscription-items');
    expect(
      await em.execute(
        "select column_name from information_schema.columns where table_name = 'payments_customers' and column_name = 'items'",
      ),
    ).toEqual([]);
    expect(await migrateDown(em, sets)).toBe('payments/0002-paid-lines');
    expect(
      await em.execute(
        "select tablename from pg_tables where tablename = 'payments_payment_lines'",
      ),
    ).toEqual([]);
    expect(await migrateUp(em, sets)).toEqual([
      'payments/0002-paid-lines',
      'payments/0003-subscription-items',
      'payments/0004-metered-usage',
    ]);
    expect(
      await em.execute('select plan, items from payments_customers where id = ?', [customer?.id]),
    ).toEqual([{ plan: 'plus', items: [] }]);
    expect((await diffSql(orm)).up).toBe('');
  } finally {
    await orm.close();
    await db.drop();
  }
});
