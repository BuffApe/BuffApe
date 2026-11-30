import { defineEntity, p } from '@mikro-orm/postgresql';
import { expect, it } from 'vitest';
import {
  describeMigrationSchema,
  diffMigrationSchema,
  type MigrationSchema,
} from './generate-schema.ts';
import { defineMigration, migrateUp } from './migrations.ts';
import { createOrm, diffSql } from './orm.ts';
import { createTestDatabase } from './testing.ts';

const Note = defineEntity({
  name: 'SchemaNote',
  tableName: 'schema_notes',
  properties: {
    id: p.integer().primary(),
    label: p.text().nullable(),
  },
});
const TenantNote = defineEntity({
  name: 'TenantSchemaNote',
  tableName: 'tenant_schema_notes',
  schema: '*',
  properties: { id: p.integer().primary() },
});

it('matches the connected SQL diff after replaying migration history', async () => {
  const db = await createTestDatabase();
  try {
    const entities = [Note, TenantNote];
    const connected = await createOrm({ url: db.url, entities });
    try {
      await migrateUp(connected.em.fork(), [
        {
          module: 'notes',
          scope: 'app',
          migrations: [
            defineMigration({
              name: '0001-init',
              up: 'create table "schema_notes" ("id" serial primary key);\ncreate table "tenant_schema_notes" ("id" serial primary key);',
              down: 'drop table "tenant_schema_notes";\ndrop table "schema_notes";',
            }),
          ],
        },
      ]);
      const expected = await diffSql(connected);
      expect(expected.up).toContain('alter table "schema_notes" add "label" text null;');
      expect(expected.down).toContain('alter table "schema_notes" drop column "label";');
      expect(expected.up).not.toContain('tenant_schema_notes');

      const target = JSON.parse(
        JSON.stringify(await describeMigrationSchema(entities)),
      ) as MigrationSchema;
      expect(target.wildcard).toEqual(['tenant_schema_notes']);
      const studio = await createOrm({ url: db.url, entities: [] });
      try {
        await expect(diffMigrationSchema(studio, target)).resolves.toEqual(expected);
      } finally {
        await studio.close();
      }
    } finally {
      await connected.close();
    }
  } finally {
    await db.drop();
  }
});
