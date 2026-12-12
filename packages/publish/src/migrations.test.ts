import { createOrm, diffSql, type MigrationSet, migrateDown, migrateUp } from '@buffcore/db';
import { createTestDatabase } from '@buffcore/db/testing';
import content from '@buffcore/modules/content';
import { expect, it } from 'vitest';
import publish from './server.ts';

// Publish's migrations, on content's tables (records are content's items): up, down and up again
// with no drift (media's table too).
it('round-trips publish up → down → up without schema drift', async () => {
  const db = await createTestDatabase();
  const orm = await createOrm({
    url: db.url,
    entities: [...(content.entities ?? []), ...(publish.entities ?? [])] as never,
  });
  const sets: MigrationSet[] = [
    { module: 'content', scope: 'buffcore', migrations: content.migrations ?? [] },
    { module: 'publish', scope: 'buffcore', migrations: publish.migrations ?? [] },
  ];
  const only = (name: string): MigrationSet[] =>
    sets.map((set) =>
      set.module === 'publish'
        ? { ...set, migrations: (set.migrations ?? []).filter((m) => m.name === name) }
        : set,
    );
  try {
    const em = orm.em.fork();
    await migrateUp(em, only('0001-init'));
    // Publish ships with its revisions, so 0002 backfills nothing and reads no other module's table.
    expect(await migrateUp(em, sets)).toEqual([
      'publish/0002-revisions',
      'publish/0003-media',
      'publish/0004-seo',
      'publish/0005-menus',
    ]);
    expect(await em.execute('select item_id, revision from publish_revisions')).toEqual([]);

    // A saved menu goes with its table.
    await em.execute(
      `insert into publish_menus (id, key, locale, navigation, revision, updated_at)
       values (gen_random_uuid(), 'top', 'en', '{"links":[]}', 'r', now())`,
    );
    expect(await migrateDown(em, sets)).toBe('publish/0005-menus');
    // A person's redirect points at no record: going down drops it, and the column comes back.
    await em.execute(
      `insert into publish_redirects (id, locale, from_path, item_id, to_path, created_at)
       values (gen_random_uuid(), 'en', '/old', null, '/a', now())`,
    );
    expect(await migrateDown(em, sets)).toBe('publish/0004-seo');
    expect(await em.execute('select from_path from publish_redirects')).toEqual([]);
    expect(await migrateDown(em, sets)).toBe('publish/0003-media');
    expect(await migrateDown(em, sets)).toBe('publish/0002-revisions');
    expect(await migrateDown(em, sets)).toBe('publish/0001-init');
    expect(
      await em.execute("select tablename from pg_tables where tablename like 'publish_%'"),
    ).toEqual([]);
    expect(await migrateUp(em, sets)).toEqual([
      'publish/0001-init',
      'publish/0002-revisions',
      'publish/0003-media',
      'publish/0004-seo',
      'publish/0005-menus',
    ]);
    expect((await diffSql(orm)).up).toBe('');
  } finally {
    await orm.close();
    await db.drop();
  }
});
