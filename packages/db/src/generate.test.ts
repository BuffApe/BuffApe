import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineEntity, p } from '@mikro-orm/postgresql';
import { afterAll, describe, expect, it } from 'vitest';
import { createMigrationFile } from './generate.ts';
import { primaryId } from './ids.ts';
import { markSensitive, marksFor, sensitiveFieldNames } from './marks.ts';
import { defineMigration } from './migrations.ts';

const Pet = defineEntity({
  name: 'Pet',
  tableName: 'gen_pets',
  properties: { id: primaryId(), name: p.string() },
});

const Owner = defineEntity({
  name: 'GenOwner',
  tableName: 'gen_owners',
  properties: { id: primaryId(), email: p.string().unique(), kind: p.enum(['a', 'b']) },
});
const Visit = defineEntity({
  name: 'GenVisit',
  tableName: 'gen_visits',
  indexes: [{ properties: ['at'] }],
  properties: {
    id: primaryId(),
    owner: () => p.manyToOne(Owner),
    at: p.datetime(),
    note: p.text().nullable(),
  },
});

const dir = mkdtempSync(join(tmpdir(), 'buffcore-generate-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('ape migrate create', () => {
  it('writes the next numbered migration from the entities, and nothing once they match', async () => {
    const file = await createMigrationFile({
      module: 'pets',
      entities: [Pet],
      migrations: [],
      dir,
      name: 'Init Pets!',
    });
    expect(file).toBe(join(dir, '0001-init-pets.ts'));
    const text = readFileSync(file as string, 'utf8');
    expect(text).toContain("name: '0001-init-pets'");
    expect(text).toContain('create table "gen_pets"');

    const sql = (key: 'up' | 'down') =>
      /`([^`]*)`/.exec(text.split(`${key}: `)[1] ?? '')?.[1] ?? '';
    const init = defineMigration({ name: '0001-init-pets', up: sql('up'), down: sql('down') });
    expect(init.down).toContain('drop table');
    expect(
      await createMigrationFile({
        module: 'pets',
        entities: [Pet],
        migrations: [init],
        dir,
        name: 'again',
      }),
    ).toBeUndefined();
  }, 30_000);
});

// The merge queue regenerates a later change's migration after rebasing: the same entities must
// give the same file, byte for byte.
describe('ape migrate create is deterministic', () => {
  it('writes the same file twice from the same entities', async () => {
    const make = async (folder: string) =>
      readFileSync(
        (await createMigrationFile({
          module: 'visits',
          entities: [Owner, Visit],
          migrations: [],
          dir: join(dir, folder),
          name: 'visits',
        })) as string,
        'utf8',
      );
    const first = await make('one');
    expect(first).toContain('create table "gen_visits"');
    expect(await make('two')).toBe(first);
  }, 60_000);
});

describe('sensitive marks', () => {
  it('collects the marks declared per entity, and every marked field name', () => {
    markSensitive('GenPerson', { email: 'contact' });
    markSensitive('GenPerson', { bio: 'content' });
    expect(marksFor('GenPerson')).toEqual({ email: 'contact', bio: 'content' });
    expect(marksFor('Nobody')).toEqual({});
    expect([...sensitiveFieldNames()]).toEqual(expect.arrayContaining(['email', 'bio']));
  });
});
