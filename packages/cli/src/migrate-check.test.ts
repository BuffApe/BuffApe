import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createOrm,
  defineEntity,
  defineMigration,
  type MigrationSet,
  migrateUp,
  p,
  primaryId,
} from '@buffcore/db';
import { createTestDatabase } from '@buffcore/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { removalsOf, widens } from './commands/migration-removals.ts';

const Note = defineEntity({
  name: 'Note',
  tableName: 'notes',
  properties: { id: primaryId(), body: p.string(), title: p.string().nullable() },
});

let orm: Awaited<ReturnType<typeof createOrm>>;
let drop: () => Promise<void>;
const create = defineMigration({
  name: '0001-init',
  up: 'create table "notes" ("id" uuid not null, "body" varchar(50) not null, "title" varchar(255) null, primary key ("id"));',
  down: 'drop table "notes";',
});
const sets: MigrationSet[] = [{ module: 'notes', scope: 'app', migrations: [create] }];
const pending = (up: string) => {
  sets[0] = {
    module: 'notes',
    scope: 'app',
    migrations: [create, defineMigration({ name: '0002-next', up, down: '' })],
  };
};

vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  openApp: async () => ({ orm, migrationSets: () => sets, close: async () => {} }),
}));

const { MIGRATE_REFUSED, migrateCheck, migrateReads, parseReads } = await import(
  './commands/migrate-check.ts'
);

beforeAll(async () => {
  const db = await createTestDatabase();
  drop = db.drop;
  orm = await createOrm({ url: db.url, entities: [Note] });
  await migrateUp(orm.em.fork(), sets);
});
afterAll(async () => {
  await orm.close();
  await drop();
});

describe('what a migration takes away', () => {
  it('reads drops, renames, type changes and required columns, and nothing that only adds', () => {
    const sql = `alter table "notes" drop column "body", add "slug" text null;
alter table notes rename column Title to "heading";
alter table "public"."notes" alter column "body" type varchar(10) using ("body"::varchar(10));
alter table "notes" alter column "title" set not null, alter column "slug" drop default;
alter table "notes" add "rank" int not null, add "kind" text not null default 'a';
alter table "notes" add constraint "notes_kind_check" check ("kind" in ('a', 'b'));
alter table "notes" rename to "posts";
drop table if exists "tags", "labels" cascade;
create index "notes_slug_index" on "notes" ("slug");`;
    expect(removalsOf(sql)).toEqual([
      { kind: 'drop-column', table: 'notes', column: 'body' },
      { kind: 'rename-column', table: 'notes', column: 'title' },
      { kind: 'type', table: 'notes', column: 'body', type: 'varchar(10)' },
      { kind: 'not-null', table: 'notes', column: 'title' },
      { kind: 'required-column', table: 'notes', column: 'rank' },
      { kind: 'rename-table', table: 'notes' },
      { kind: 'drop-table', table: 'tags' },
      { kind: 'drop-table', table: 'labels' },
    ]);
  });

  it('lets a varchar grow or become text, and takes any other type change as narrowing', () => {
    const varchar = { dataType: 'character varying', length: 50 };
    expect(widens(varchar, 'varchar(255)')).toBe(true);
    expect(widens(varchar, 'text')).toBe(true);
    expect(widens(varchar, 'varchar(10)')).toBe(false);
    expect(widens({ dataType: 'character varying', length: null }, 'varchar(10)')).toBe(false);
    expect(widens({ dataType: 'integer', length: null }, 'bigint')).toBe(false);
    expect(widens(undefined, 'text')).toBe(false);
  });
});

describe('ape migrate check', () => {
  const output = () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    return {
      lines: () => log.mock.calls.map((c) => String(c[0])),
      restore: () => log.mockRestore(),
    };
  };

  it("prints what this release's entities read, as one line of JSON", async () => {
    const out = output();
    await migrateReads();
    const [line] = out.lines();
    out.restore();
    expect(JSON.parse(line as string)).toEqual({ reads: { notes: ['body', 'id', 'title'] } });
    expect(parseReads(`{"level":30,"msg":"started"}\n${line}\n`)).toEqual({
      notes: ['body', 'id', 'title'],
    });
    expect(parseReads('Up to date.')).toBeNull();
  });

  /** Run the check: its exit code (2 refused), and what it said on stderr. */
  const check = async (options: { reads?: string }) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await migrateCheck(options);
      return { code: process.exitCode ?? 0, said: error.mock.calls.map((c) => c[0]).join('\n') };
    } finally {
      error.mockRestore();
      process.exitCode = undefined;
    }
  };

  it('refuses a migration dropping a column the running release reads (exit 2), and allows it once that release no longer does, or none runs', async () => {
    pending('alter table "notes" drop column "body";');
    const dir = (await import('node:os')).tmpdir();
    let files = 0;
    const reads = (value: Record<string, string[]>) => {
      const file = join(dir, `ape-reads-${process.pid}-${files++}.txt`);
      writeFileSync(file, `${JSON.stringify({ reads: value })}\n`);
      return file;
    };
    const out = output();
    expect(await check({ reads: reads({ notes: ['body', 'id', 'title'] }) })).toEqual({
      code: MIGRATE_REFUSED,
      said: expect.stringMatching(/notes\/0002-next drops the column notes\.body/),
    });
    // Without what it reads, everything the database has counts.
    expect((await check({})).said).toMatch(/drops the column notes\.body/);
    expect(await check({ reads: reads({ notes: ['id', 'title'] }) })).toEqual({
      code: 0,
      said: '',
    });
    expect(out.lines().at(-1)).toBe(
      '1 pending migration(s): none takes away what the running release reads.',
    );
    // No release runs (ape deploy says so with {}): nothing reads the schema.
    expect((await check({ reads: reads({}) })).code).toBe(0);
    out.restore();
  });

  it('allows what only adds or widens, and refuses a narrower type', async () => {
    const out = output();
    pending('alter table "notes" add "slug" text null, alter column "body" type varchar(100);');
    expect((await check({})).code).toBe(0);
    pending('alter table "notes" alter column "body" type varchar(20);');
    expect((await check({})).said).toMatch(/changes the type of notes\.body to varchar\(20\)/);
    pending('create table "tags" ("id" uuid not null);\ndrop table "tags";');
    expect((await check({})).code).toBe(0);
    out.restore();
  });
});
