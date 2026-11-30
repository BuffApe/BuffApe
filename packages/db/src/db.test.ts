import { defineEntity, type MikroORM, p } from '@mikro-orm/postgresql';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { primaryId, uuidv7 } from './ids.ts';
import { checkDeclaredMigrations, migrationPackages } from './migration-records.ts';
import {
  defineMigration,
  migrateDown,
  migrateUp,
  migrationStatus,
  revertModule,
} from './migrations.ts';
import { createOrm, diffSql } from './orm.ts';
import { decrypt, EncryptedText, encrypt, setEncryptionKey } from './secrets.ts';
import { runSeeds } from './seeds.ts';
import { createTestDatabase } from './testing.ts';

const Note = defineEntity({
  name: 'Note',
  tableName: 'notes',
  properties: {
    id: primaryId(),
    title: p.string(),
    state: p.enum(['draft', 'published'] as const).default('draft'),
    detail: p.json<{ words: number }>().nullable(),
    token: p.type(EncryptedText).nullable(),
    createdAt: p.datetime().onCreate(() => new Date()),
  },
});

setEncryptionKey(Buffer.alloc(32, 7).toString('base64'));

const recordUpgrade = {
  module: 'kernel',
  scope: 'buffcore' as const,
  migrations: [migrationPackages],
};

describe('ids and secrets', () => {
  it('makes time-ordered UUIDv7s', () => {
    const a = uuidv7(1_000);
    const b = uuidv7(2_000);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a < b).toBe(true);
  });

  it('encrypts and decrypts, and detects tampering', () => {
    const sealed = encrypt('oauth-token');
    expect(sealed).not.toContain('oauth-token');
    expect(decrypt(sealed)).toBe('oauth-token');
    const parts = sealed.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => decrypt(parts.join('.'))).toThrow();
  });
});

describe('migrations and seeds', () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let orm: MikroORM;

  beforeAll(async () => {
    db = await createTestDatabase();
    orm = await createOrm({ url: db.url, entities: [Note], poolMax: 1 });
  });

  afterAll(async () => {
    await orm?.close();
    await db?.drop();
  });

  it('refuses the entire migration set when a different package applied one of its migrations', async () => {
    const em = orm.em.fork();
    await migrateUp(em, [recordUpgrade]);
    const set = (name: string) => ({
      module: 'payments',
      scope: 'app' as const,
      package: `@example/${name}`,
      migrations: [
        defineMigration({
          name: '0001-init',
          up: `create table ${name}_items (id int)`,
          down: `drop table ${name}_items`,
        }),
      ],
    });
    for (const [first, second] of [
      ['alpha', 'beta'],
      ['beta', 'alpha'],
    ] as const) {
      const owner = set(first);
      const other = set(second);
      const extra = defineMigration({
        name: '0002-extra',
        up: 'create table extra_items (id int)',
        down: 'drop table extra_items',
      });
      expect(await migrateUp(em, [owner])).toEqual(['payments/0001-init']);
      try {
        expect(await migrateUp(em, [owner])).toEqual([]);
        const message = `Migration payments/0001-init is claimed by both @example/${first} and @example/${second}.`;
        await expect(migrationStatus(em, [owner, other])).rejects.toThrow(message);
        await expect(
          migrateUp(em, [{ ...other, migrations: [extra, ...other.migrations] }]),
        ).rejects.toThrow(message);
        await expect(migrateDown(em, [other])).rejects.toThrow(message);
        await expect(revertModule(em, other)).rejects.toThrow(message);
        expect(await em.execute("select to_regclass('extra_items')::text as extra")).toEqual([
          { extra: null },
        ]);
      } finally {
        await revertModule(em, owner);
      }
    }
  });

  it('refuses a name listed twice in one migration set', () => {
    const step = defineMigration({ name: '0001-init', up: 'select 1', down: 'select 1' });
    expect(() =>
      checkDeclaredMigrations([
        { module: 'items', scope: 'app', package: '@example/items', migrations: [step, step] },
      ]),
    ).toThrow('Migration items/0001-init is listed twice in the same set.');
  });

  it('refuses clashes across declared sets before applying any migration', async () => {
    const em = orm.em.fork();
    await migrateUp(em, [recordUpgrade]);
    const step = defineMigration({
      name: '0001-init',
      up: 'create table before_clash (id int)',
      down: 'drop table before_clash',
    });
    const set = {
      module: 'declared',
      scope: 'app' as const,
      package: '@example/first',
      migrations: [step],
    };
    await expect(migrateUp(em, [set, { ...set, package: '@example/second' }])).rejects.toThrow(
      'Migration declared/0001-init is claimed by both @example/first and @example/second.',
    );
    expect(await em.execute("select to_regclass('before_clash')::text as name")).toEqual([
      { name: null },
    ]);
  });

  it('round-trips the package column and keeps legacy records as NULL for either package', async () => {
    const em = orm.em.fork();
    await migrateUp(em, [recordUpgrade]);
    await migrateDown(em, [recordUpgrade]);
    const legacy = {
      module: 'payments',
      scope: 'app' as const,
      migrations: [defineMigration({ name: '0001-init', up: 'select 1', down: 'select 1' })],
    };
    const columns = (manager = em) =>
      manager.execute<{ table_name: string }[]>(
        "select table_name from information_schema.columns where table_schema = current_schema() and column_name = 'package' order by table_name",
      );
    const present = [{ table_name: 'app_migrations' }, { table_name: 'buffcore_migrations' }];
    const upgraded = 'kernel/0002-migration-packages';

    expect(await columns()).toEqual([]);
    await migrateUp(em, [legacy]);
    await em.transactional(async (tx) => {
      await tx.execute('alter table app_migrations add column package text');
      expect(await migrateUp(tx, [recordUpgrade])).toEqual([upgraded]);
      expect(await columns(tx)).toEqual(present);
      await tx.execute('alter table buffcore_migrations drop column package');
      expect(await migrateDown(tx, [recordUpgrade])).toBe(upgraded);
    });
    expect(await columns()).toEqual([]);
    expect(await migrateUp(em, [recordUpgrade])).toEqual([upgraded]);
    expect(await columns()).toEqual(present);
    for (const owner of ['@example/alpha', '@example/beta']) {
      expect(await migrateUp(em, [{ ...legacy, package: owner }])).toEqual([]);
    }
    expect(
      await em.execute("select package from app_migrations where module = 'payments'"),
    ).toEqual([{ package: null }]);
  });

  it.each([
    ['app', 'app_migrations'],
    ['buffcore', 'buffcore_migrations'],
  ] as const)('accepts a renamed package after updating %s records', async (scope, table) => {
    const em = orm.em.fork();
    await migrateUp(em, [recordUpgrade]);
    const module = `renamed_${scope}`;
    const set = {
      module,
      scope,
      package: '@example/old',
      migrations: [
        defineMigration({
          name: '0001-init',
          up: `create table ${module}_items (id int)`,
          down: `drop table ${module}_items`,
        }),
      ],
    };
    const renamed = { ...set, package: '@example/new' };
    await migrateUp(em, [set]);
    await em.execute(`insert into ${module}_items values (42)`);

    const update = `update ${table} set package = '@example/new' where module = '${module}' and package = '@example/old'`;
    await expect(migrationStatus(em, [renamed])).rejects.toThrow(
      `run \`${update}\` on the database`,
    );
    await em.execute(update);
    expect(await migrateUp(em, [renamed])).toEqual([]);
    expect(await migrationStatus(em, [renamed])).toEqual([
      { id: `${module}/0001-init`, applied: true },
    ]);
    expect(await em.execute(`select id from ${module}_items`)).toEqual([{ id: 42 }]);
    await revertModule(em, renamed);
  });

  it('commits each extension migration before the next one uses its changes', async () => {
    const em = orm.em.fork();
    const type = {
      name: '0001-type',
      up: "create type item_state as enum ('open')",
      down: 'drop type item_state',
    };
    const add = {
      name: '0002-value',
      up: "alter type item_state add value 'closed'",
      down: 'select 1',
    };
    const use = {
      name: '0003-table',
      up: "create table item_states (state item_state default 'closed')",
      down: 'drop table item_states',
    };
    const set = {
      module: 'items',
      scope: 'app' as const,
      package: '@example/items',
      migrations: [add, use],
    };
    await migrateUp(em, [recordUpgrade, { ...set, migrations: [type] }]);
    expect(await migrateUp(em, [set])).toEqual(['items/0002-value', 'items/0003-table']);
    await revertModule(em, { ...set, migrations: [type, add, use] });
  });

  it('releases an extension lock when SQL fails and lets the next attempt run', async () => {
    const em = orm.em.fork();
    const set = {
      module: 'items',
      scope: 'app' as const,
      package: '@example/items',
      migrations: [{ name: '0001-init', up: 'select 1/0', down: 'select 1' }],
    };
    await migrateUp(em, [recordUpgrade]);
    await expect(migrateUp(em, [set])).rejects.toThrow('division by zero');
    const fixed = { ...set, migrations: [{ name: '0001-init', up: 'select 1', down: 'select 1' }] };
    await em.transactional(async (tx) => {
      expect(await migrateUp(tx, [fixed])).toEqual(['items/0001-init']);
    });
    expect(await migrateUp(em, [fixed])).toEqual([]);
    await revertModule(em, fixed);
  });

  it('serializes the package check across two interleaved migrations', async () => {
    const em = orm.em.fork();
    await migrateUp(em, [recordUpgrade]);
    const concurrent = await createOrm({ url: db.url, entities: [], poolMax: 2 });
    const barrier = "hashtext('db-test:pause-migration')";
    const first = {
      module: 'interleaved',
      scope: 'app' as const,
      package: '@example/first',
      migrations: [
        { name: '0001-init', up: `select pg_advisory_xact_lock(${barrier})`, down: 'select 1' },
      ],
    };
    const second = { ...first, package: '@example/second' };
    const attempts: Promise<string[]>[] = [];
    try {
      const pool = await em.getConnection().getNativeClient();
      const client = await pool.connect();
      try {
        await client.query(`select pg_advisory_lock(${barrier})`);
        const waitForLocks = (waiting: number) =>
          vi.waitFor(async () => {
            expect(
              (
                await client.query(`select count(*)::int as waiting from pg_locks
                where locktype = 'advisory' and not granted
                and database = (select oid from pg_database where datname = current_database())`)
              ).rows,
            ).toEqual([{ waiting }]);
          });
        const start = (set: typeof first) => {
          const attempt = migrateUp(concurrent.em.fork(), [set]);
          void attempt.catch(() => undefined);
          attempts.push(attempt);
        };
        start(first);
        await waitForLocks(1);
        start(second);
        await waitForLocks(2);
      } finally {
        client.release(true);
      }
      const [applied, refused] = await Promise.allSettled(attempts);
      expect(applied).toEqual({ status: 'fulfilled', value: ['interleaved/0001-init'] });
      expect(refused).toMatchObject({
        status: 'rejected',
        reason: {
          message: expect.stringContaining('is claimed by both @example/first and @example/second'),
        },
      });
      await revertModule(em, first);
    } finally {
      await Promise.allSettled(attempts);
      await concurrent.close();
    }
  });

  it('generates, applies, reverts and re-applies a module migration', async () => {
    await orm.em.execute('create table other_module (id int primary key)');
    const { up, down } = await diffSql(orm);
    expect(up + down).not.toContain('other_module');
    expect(up).toMatch(/create table "notes"/);
    expect(up).toMatch(/timestamptz/);
    // `primaryId()` is a plain uuid primary key to the database: no default, no extra column.
    expect(up).toMatch(/\("id" uuid not null, "title"/);
    expect(up).toMatch(/primary key \("id"\)\);/);
    const sets = [
      {
        module: 'notes',
        scope: 'buffcore' as const,
        migrations: [defineMigration({ name: '0001_init', up, down })],
      },
    ];
    const em = orm.em.fork();

    expect(await migrateUp(em, sets)).toEqual(['notes/0001_init']);
    expect(await migrateUp(em, sets)).toEqual([]);
    expect(await migrateDown(em, sets)).toBe('notes/0001_init');
    expect((await migrationStatus(em, sets))[0]?.applied).toBe(false);
    expect(await migrateUp(em, sets)).toEqual(['notes/0001_init']);
    expect((await diffSql(orm)).up.trim()).toBe('');
  });

  it("reverts one module's applied migrations, newest first, and leaves the others", async () => {
    const em = orm.em.fork();
    const step = (name: string, table: string) =>
      defineMigration({
        name,
        up: `create table ${table} (id int primary key)`,
        down: `drop table ${table}`,
      });
    const box = {
      module: 'box',
      scope: 'app' as const,
      migrations: [step('0001_init', 'box_items'), step('0002_more', 'box_more')],
    };
    const keep = { module: 'keep', scope: 'app' as const, migrations: [step('0001_init', 'kept')] };
    await migrateUp(em, [box, keep]);
    expect(await revertModule(em, box)).toEqual(['box/0002_more', 'box/0001_init']);
    expect(await revertModule(em, box)).toEqual([]);
    const [gone] = await em.execute<{ t: string | null; k: string | null }[]>(
      "select to_regclass('box_items')::text as t, to_regclass('kept')::text as k",
    );
    expect(gone).toEqual({ t: null, k: 'kept' });
  });

  it("renames a database's mata_migrations from before the rename, keeping what it recorded", async () => {
    const em = orm.em.fork();
    await em.execute('drop table if exists buffcore_migrations');
    await em.execute(
      'create table mata_migrations (module text not null, name text not null, executed_at timestamptz not null default clock_timestamp(), primary key (module, name))',
    );
    await em.execute("insert into mata_migrations (module, name) values ('old', '0001_init')");
    const sets = [
      {
        module: 'old',
        scope: 'buffcore' as const,
        migrations: [defineMigration({ name: '0001_init', up: 'select 1', down: 'select 1' })],
      },
    ];

    expect(await migrateUp(em, sets)).toEqual([]);
    const [old] = await em.execute<{ t: string | null }[]>(
      "select to_regclass('mata_migrations')::text as t",
    );
    expect(old?.t).toBeNull();
    expect((await migrationStatus(em, sets))[0]?.applied).toBe(true);
  });

  it('stores secret fields encrypted and seeds by scenario', async () => {
    const em = orm.em.fork();
    await runSeeds(em, 'minimal', [
      {
        module: 'notes',
        seeds: { minimal: async (tx) => void tx.create(Note, { title: 'Hello', token: 'shh' }) },
      },
    ]);
    const [row] = await em.execute<{ id: string; token: string; state: string }[]>(
      'select id, token, state from notes',
    );
    // The row got a UUIDv7 from `primaryId()`; one the code sets is kept.
    expect(row?.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    const own = uuidv7();
    await em.persist(em.create(Note, { id: own, title: 'Mine' })).flush();
    expect((await em.fork().findOneOrFail(Note, { title: 'Mine' })).id).toBe(own);
    expect(row?.state).toBe('draft');
    expect(row?.token).not.toBe('shh');
    const note = await orm.em.fork().findOneOrFail(Note, { title: 'Hello' });
    expect(note.token).toBe('shh');
    await expect(runSeeds(em, 'nope', [])).rejects.toThrow(/No module seeds/);
  });
});
