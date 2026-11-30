import { randomBytes } from 'node:crypto';
import { migrateDown, migrateUp, uuidv7 } from '@buffcore/db';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import type { Storage } from '@buffcore/storage';
import { createTestStorage } from '@buffcore/storage/testing';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BackupError } from './backup-error.ts';
import { openBackupParts, part, seal, sealStream } from './backup-format.ts';
import {
  BACKUP_PREFIX,
  listBackups,
  type PgTools,
  rowCounts,
  runBackup,
  type VolumeTools,
} from './backups.ts';
import { OpsBackup } from './entities.ts';
import ops from './manifest.ts';
import { readParts, restoreBackup, testBackup } from './restore.ts';
import { opsStatus } from './status.ts';

const KEY = randomBytes(32).toString('base64');
const OTHER_KEY = randomBytes(32).toString('base64');
/** A value only this test's database holds: the bucket must never show it. */
const MARKER = `made-up-marker-${randomBytes(6).toString('hex')}`;
const DAY = 86_400_000;

async function* stream(...chunks: Uint8Array[]) {
  for (const chunk of chunks) yield chunk;
}
const whole = async (body: AsyncIterable<Uint8Array>) => {
  const chunks: Uint8Array[] = [];
  for await (const chunk of body) chunks.push(chunk);
  return Buffer.concat(chunks);
};
/** A stored backup opened: each part's name and bytes, in order. */
async function openAll(key: string, stored: Uint8Array) {
  const opened: { name: string; bytes: Buffer }[] = [];
  for await (const { name, body } of openBackupParts(Buffer.from(key, 'base64'), stream(stored)))
    opened.push({ name, bytes: await whole(body) });
  return opened;
}
/** pg_dump stopping partway: the backup fails, and leaves no object. */
const dumpFails = (tools: PgTools): PgTools => ({
  ...tools,
  async *dump() {
    yield Buffer.from('PGDMP');
    throw new Error('pg_dump stopped');
  },
});
/** When an object key says its backup was made. */
const keyTime = (objectKey: string) =>
  Date.parse(
    objectKey
      .slice(BACKUP_PREFIX.length, BACKUP_PREFIX.length + 24)
      .replace(/T(\d\d)-(\d\d)-(\d\d)/, 'T$1:$2:$3'),
  );

/**
 * Stand-ins for pg_dump and pg_restore (the real ones run in Docker: the CLI's backup test). The
 * "dump" is the marker and each table's count, as JSON; the "restore" makes tables with those
 * counts in the database it is given, and notes that database's name and that it existed.
 */
function fakeTools(t: TestApp) {
  const seen = {
    snapshots: [] as string[],
    restoredInto: [] as string[],
    existed: [] as boolean[],
  };
  const tools: PgTools = {
    async *dump(_url, snapshot) {
      seen.snapshots.push(snapshot);
      const counts = await rowCounts((sql) => t.app.orm.em.fork().execute(sql));
      const dump = Buffer.from(JSON.stringify({ marker: MARKER, counts }));
      // In two pieces, as a process writes it.
      yield dump.subarray(0, 10);
      yield dump.subarray(10);
    },
    async restore(url, dump) {
      const name = new URL(url).pathname.slice(1);
      seen.restoredInto.push(name);
      const [row] = await t.app.orm.em
        .fork()
        .execute('select count(*)::int as n from pg_database where datname = ?', [name]);
      seen.existed.push(row?.n === 1);
      const { counts } = JSON.parse((await whole(dump)).toString()) as {
        counts: Record<string, number>;
      };
      const client = new pg.Client({ connectionString: url });
      await client.connect();
      for (const [table, n] of Object.entries(counts)) {
        const [schema, name] = table.split('.') as [string, string];
        await client.query(`create schema if not exists "${schema}"`);
        await client.query(`create table "${schema}"."${name}" (n int)`);
        await client.query(`insert into "${schema}"."${name}" select generate_series(1, ${n})`);
      }
      await client.end();
    },
  };
  return { tools, seen };
}

/**
 * Stand-ins for the containers' volumes (the real ones are Docker's: the CLI's volume test): each
 * volume is bytes in memory; `check` and `putBack` note what they were given.
 */
function fakeVolumes(data: Record<string, Buffer | null>) {
  const seen = { checked: [] as [string, string][], putBack: [] as string[] };
  const volumes: VolumeTools = {
    names: Object.keys(data),
    async read(name) {
      const bytes = data[name];
      return bytes ? stream(bytes.subarray(0, 3), bytes.subarray(3)) : null;
    },
    async check(name, tar) {
      seen.checked.push([name, (await whole(tar)).toString()]);
    },
    async putBack(name, tar) {
      const bytes = await whole(tar);
      if (data[name]?.length) return false;
      data[name] = bytes;
      seen.putBack.push(name);
      return true;
    },
  };
  return { volumes, seen, data };
}

describe('backups', () => {
  let t: TestApp;
  let bucket: Awaited<ReturnType<typeof createTestStorage>>;
  let fake: ReturnType<typeof fakeTools>;
  const options = (overrides: {
    key?: string | undefined;
    storage?: Storage;
    tools?: PgTools;
    volumes?: VolumeTools;
  }) => ({
    key: KEY,
    storage: bucket.storage,
    tools: fake.tools,
    ...overrides,
  });
  const backUp = (overrides = {}) => runBackup({ app: t.app }, options(overrides));
  const test = (overrides = {}) => testBackup({ app: t.app }, options(overrides));
  const rows = () => t.app.orm.em.fork().find(OpsBackup, {}, { orderBy: { at: 'asc' } });
  const read = async (key: string) => {
    const stream = await bucket.storage.get(key);
    return stream ? Buffer.from(await new Response(stream).arrayBuffer()) : null;
  };
  const exists = async (database: string) =>
    (await t.app.orm.em.fork().execute('select 1 from pg_database where datname = ?', [database]))
      .length > 0;

  beforeAll(async () => {
    t = await createTestApp({ modules: [ops] });
    bucket = await createTestStorage();
  });
  afterAll(async () => {
    await bucket?.drop();
    await t?.close();
  });
  beforeEach(async () => {
    fake = fakeTools(t);
    await t.app.orm.em.fork().execute('truncate ops_backups');
    await bucket.storage.removePrefix(BACKUP_PREFIX);
  });

  it('stores the dump only encrypted, under backups/, and records it with its counts', async () => {
    const done = await backUp();
    expect(done.objectKey.startsWith(BACKUP_PREFIX)).toBe(true);
    expect(done.objectKey).toMatch(/\.dump\.enc$/);
    // The dump ran in the snapshot the counts were taken in.
    expect(fake.seen.snapshots).toEqual([expect.stringMatching(/^[0-9A-F]+-[0-9A-F]+-\d+$/)]);
    const stored = (await read(done.objectKey)) as Buffer;
    expect(stored.length).toBe(done.bytes);
    expect(stored.subarray(0, 8).toString()).toBe('BUFFBAK3');
    expect(stored.includes(MARKER)).toBe(false);
    expect(stored.includes('ops_switches')).toBe(false);
    const opened = await openAll(KEY, stored);
    expect(opened.map((p) => p.name)).toEqual(['manifest', 'database', 'files', 'volumes']);
    const manifest = JSON.parse(opened[0]?.bytes.toString() as string);
    expect(JSON.parse(opened[1]?.bytes.toString() as string)).toMatchObject({ marker: MARKER });
    expect(JSON.parse(opened[2]?.bytes.toString() as string)).toEqual([]);
    const [row] = await rows();
    expect(row).toMatchObject({ kind: 'backup', ok: true, reason: null, bytes: done.bytes });
    expect(row?.objectKey).toBe(done.objectKey);
    expect(row?.counts?.['public.ops_backups']).toBe(0);
    expect(done.tables).toBe(Object.keys(row?.counts ?? {}).length);
    // The counts and the time are sealed in the backup itself, so a restore needs no row.
    expect(manifest.counts).toEqual(row?.counts);
    // Taken by the database's clock, the row's and the key's by this process's: close, not ordered.
    expect(Math.abs(Date.parse(manifest.at) - (row?.at.getTime() as number))).toBeLessThan(60_000);
    expect(Math.abs(Date.parse(manifest.at) - keyTime(done.objectKey))).toBeLessThan(60_000);
  });

  it('holds every upload, read as it streams, and the restore test reads each one back', async () => {
    const big = randomBytes(200_000);
    await bucket.storage.put('uploads/u1/processed', Buffer.from(MARKER));
    await bucket.storage.put('uploads/u2/original', big);
    await bucket.storage.put('elsewhere/not-an-upload', Buffer.from('x'));
    try {
      const done = await backUp();
      expect(done.files).toBe(2);
      const stored = (await read(done.objectKey)) as Buffer;
      expect(stored.includes(MARKER)).toBe(false);
      const opened = await openAll(KEY, stored);
      expect(opened.map((p) => p.name)).toEqual([
        'manifest',
        'database',
        'uploads/u1/processed',
        'uploads/u2/original',
        'files',
        'volumes',
      ]);
      expect(opened[2]?.bytes.toString()).toBe(MARKER);
      expect(Buffer.compare(opened[3]?.bytes as Buffer, big)).toBe(0);
      expect(JSON.parse(opened[4]?.bytes.toString() as string)).toEqual([
        { key: 'uploads/u1/processed', bytes: MARKER.length },
        { key: 'uploads/u2/original', bytes: big.length },
      ]);
      const tested = await test();
      expect(tested).toMatchObject({ files: 2, fileBytes: MARKER.length + big.length });
    } finally {
      await bucket.storage.removePrefix('uploads/');
      await bucket.storage.removePrefix('elsewhere/');
    }
  });

  it('leaves out an upload removed while the backup ran, and fails a test whose files differ', async () => {
    await bucket.storage.put('uploads/kept/processed', Buffer.from('kept'));
    await bucket.storage.put('uploads/gone/processed', Buffer.from('gone'));
    try {
      // Listed with the snapshot, then removed (a person's deletion) before it was read.
      const removing: Storage = {
        ...bucket.storage,
        get: async (key) => (key.includes('/gone/') ? null : bucket.storage.get(key)),
      };
      const done = await backUp({ storage: removing });
      expect(done.files).toBe(1);
      expect(await test()).toMatchObject({ files: 1 });
      const parts = await openAll(KEY, (await read(done.objectKey)) as Buffer);
      expect(parts.map((p) => p.name)).toEqual([
        'manifest',
        'database',
        'uploads/kept/processed',
        'files',
        'volumes',
      ]);
    } finally {
      await bucket.storage.removePrefix('uploads/');
    }
  });

  it("holds each container's volume after the files, and the restore test unpacks each one", async () => {
    // `cache` has no volume yet (its container never ran): nothing to hold.
    const fake = fakeVolumes({ counter: Buffer.from(`tar of ${MARKER}`), cache: null });
    const done = await backUp({ volumes: fake.volumes });
    expect(done.volumes).toBe(1);
    const stored = (await read(done.objectKey)) as Buffer;
    expect(stored.includes(MARKER)).toBe(false);
    const opened = await openAll(KEY, stored);
    expect(opened.map((p) => p.name)).toEqual([
      'manifest',
      'database',
      'files',
      'volumes/counter',
      'volumes',
    ]);
    expect(JSON.parse(opened[4]?.bytes.toString() as string)).toEqual([
      { key: 'volumes/counter', bytes: `tar of ${MARKER}`.length },
    ]);
    const tested = await test({ volumes: fake.volumes });
    expect(tested).toMatchObject({ volumes: 1, volumeBytes: `tar of ${MARKER}`.length });
    expect(fake.seen.checked).toEqual([['counter', `tar of ${MARKER}`]]);
  });

  it('fails a restore test whose files or volumes differ from their lists, or that does not unpack', async () => {
    const done = await backUp();
    const [manifest, database] = (await openAll(KEY, (await read(done.objectKey)) as Buffer)).map(
      (p) => p.bytes,
    );
    /** A backup made of these parts, stored as the newest. */
    const store = async (made: [string, Buffer][]) => {
      async function* plain() {
        for (const [name, bytes] of made) yield* part(name, [bytes]);
      }
      const chunks: Uint8Array[] = [];
      for await (const chunk of sealStream(Buffer.from(KEY, 'base64'), plain())) chunks.push(chunk);
      await bucket.storage.put(`${BACKUP_PREFIX}9999-crafted.dump.enc`, Buffer.concat(chunks));
    };
    const json = (value: object) => Buffer.from(JSON.stringify(value));
    const head: [string, Buffer][] = [
      ['manifest', manifest as Buffer],
      ['database', database as Buffer],
    ];
    // No manifest first: refused before any database is made.
    await store([['database', database as Buffer]]);
    await expect(test()).rejects.toMatchObject({ reason: 'failed' });
    await store([
      ...head,
      ['uploads/a/processed', Buffer.from('a file')],
      ['files', json([{ key: 'uploads/a/processed', bytes: 99 }])],
    ]);
    await expect(test()).rejects.toMatchObject({
      reason: 'counts_differ',
      message: "The restored files differ from the backup's in uploads/a/processed.",
    });
    await store([
      ...head,
      ['files', json([])],
      ['volumes/counter', Buffer.from('a tar')],
      ['volumes', json([{ key: 'volumes/counter', bytes: 5 }])],
    ]);
    // Without the tools (a product that no longer declares it), each volume is read to its end.
    expect(await test()).toMatchObject({ volumes: 1, volumeBytes: 5 });
    const failing: VolumeTools = {
      ...fakeVolumes({}).volumes,
      check: async () => {
        throw new Error('tar could not unpack it');
      },
    };
    await expect(test({ volumes: failing })).rejects.toMatchObject({
      reason: 'restore_failed',
      message: 'tar could not unpack it',
    });
  }, 60_000);

  it('fails a backup whose volume cannot be read, leaving no object', async () => {
    const failing: VolumeTools = {
      ...fakeVolumes({ counter: Buffer.from('x') }).volumes,
      async read() {
        return (async function* () {
          yield Buffer.from('part of a tar');
          throw new Error('tar could not read the volume');
        })();
      },
    };
    await expect(backUp({ volumes: failing })).rejects.toMatchObject({ reason: 'dump_failed' });
    expect(await listBackups(bucket.storage)).toEqual([]);
  });

  it('restores the newest into a scratch database it made, finds the same counts, and drops it', async () => {
    await backUp();
    const newest = await backUp();
    const done = await test();
    expect(done.objectKey).toBe(newest.objectKey);
    const [scratch] = fake.seen.restoredInto;
    const live = new URL(t.app.env.DATABASE_URL).pathname.slice(1);
    expect(scratch).toMatch(new RegExp(`^${live}_restore_[0-9a-f]{10}$`));
    expect(fake.seen.existed).toEqual([true]);
    expect(await exists(scratch as string)).toBe(false);
    expect(await exists(live)).toBe(true);
    expect((await rows()).at(-1)).toMatchObject({
      kind: 'restore_test',
      ok: true,
      objectKey: newest.objectKey,
    });
  });

  it('first drops a scratch database a stopped test left behind', async () => {
    const live = new URL(t.app.env.DATABASE_URL).pathname.slice(1);
    const left = `${live}_restore_0123456789`;
    await t.app.orm.em.fork().execute(`create database ${left}`);
    await backUp();
    await test();
    expect(await exists(left)).toBe(false);
    expect(await exists(live)).toBe(true);
  });

  it('refuses a missing or short key, and the field-encryption key, without showing it', async () => {
    const encryption = t.app.env.APE_ENCRYPTION_KEY;
    const short = randomBytes(16).toString('base64');
    for (const key of [undefined, '', short, encryption]) {
      const error = await backUp({ key }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(BackupError);
      expect((error as BackupError).reason).toBe('bad_key');
      if (key) expect((error as Error).message).not.toContain(key);
    }
    await expect(test({ key: short })).rejects.toThrow(/APE_BACKUP_KEY must be 32/);
    expect(fake.seen.snapshots).toHaveLength(0);
    expect((await rows()).map((r) => [r.kind, r.ok, r.reason])).toEqual([
      ['backup', false, 'bad_key'],
      ['backup', false, 'bad_key'],
      ['backup', false, 'bad_key'],
      ['backup', false, 'bad_key'],
      ['restore_test', false, 'bad_key'],
    ]);
  });

  it('fails honestly with another key, making no scratch database, and keeps the key out of every row', async () => {
    const done = await backUp();
    const error = await test({ key: OTHER_KEY }).catch((e: unknown) => e);
    expect(error).toMatchObject({ reason: 'wrong_key' });
    expect((error as Error).message).toMatch(/does not open the backup/);
    expect((error as Error).message).not.toContain(OTHER_KEY);
    expect(fake.seen.restoredInto).toHaveLength(0);
    expect((await rows()).at(-1)).toMatchObject({
      kind: 'restore_test',
      ok: false,
      reason: 'wrong_key',
      objectKey: done.objectKey,
    });
    const all = JSON.stringify(
      await t.app.orm.em.fork().execute('select row_to_json(b) as r from ops_backups b'),
    );
    for (const key of [KEY, OTHER_KEY]) {
      expect(all).not.toContain(key);
      expect(all).not.toContain(Buffer.from(key, 'base64').toString('hex'));
    }
  });

  it('opens nothing that was changed, cut short or reordered, chunk by chunk', async () => {
    const key = randomBytes(32).toString('base64');
    const big = randomBytes(200_000);
    async function* plain() {
      yield* part('manifest', [Buffer.from('{}')]);
      yield* part('database', [big]);
    }
    const chunks: Buffer[] = [];
    for await (const chunk of sealStream(Buffer.from(key, 'base64'), plain())) chunks.push(chunk);
    const sealed = Buffer.concat(chunks);
    // A header, three full chunks and a last one.
    expect(chunks.map((c) => c.length)).toEqual([
      15,
      65552,
      65552,
      65552,
      sealed.length - 15 - 3 * 65552,
    ]);
    const opened = await openAll(key, sealed);
    expect(Buffer.compare(opened[1]?.bytes as Buffer, big)).toBe(0);
    const fails = (bytes: Buffer, key_ = key) => expect(openAll(key_, bytes)).rejects;
    for (const byte of [9, 20, 70_000, sealed.length - 1]) {
      const changed = Buffer.from(sealed);
      changed[byte] = (changed[byte] as number) ^ 1;
      await fails(changed).toMatchObject({ reason: 'wrong_key' });
    }
    const [header, one, two, three, last] = chunks as Buffer[];
    // Cut after a full chunk, or with chunks swapped: no chunk there is the last one.
    await fails(Buffer.concat([header as Buffer, one as Buffer, two as Buffer])).toMatchObject({
      reason: 'wrong_key',
    });
    await fails(
      Buffer.concat([
        header as Buffer,
        two as Buffer,
        one as Buffer,
        three as Buffer,
        last as Buffer,
      ]),
    ).toMatchObject({ reason: 'wrong_key' });
    await fails(sealed.subarray(0, 20)).toMatchObject({ reason: 'wrong_key' });
    await fails(sealed.subarray(0, 12)).toMatchObject({ reason: 'failed' });
    await fails(sealed, OTHER_KEY).toMatchObject({ reason: 'wrong_key' });
  });

  it('still opens a backup v0.6.0 made, held whole as it was, and refuses an older format', async () => {
    const key = randomBytes(32);
    const at = new Date('2026-10-13T06:10:00.123Z');
    const counts = { 'public.a': 3, 'public.b': 0 };
    const sealed = seal(key, { at, counts }, Buffer.from(MARKER));
    const base64 = key.toString('base64');
    const opened = await openAll(base64, sealed);
    expect(opened.map((p) => [p.name, p.bytes.toString()])).toEqual([
      ['manifest', JSON.stringify({ at, counts })],
      ['database', MARKER],
      ['files', '[]'],
    ]);
    const changed = Buffer.from(sealed);
    changed[40] = (changed[40] as number) ^ 1;
    await expect(openAll(base64, changed)).rejects.toMatchObject({ reason: 'wrong_key' });
    const older = Buffer.concat([Buffer.from('MATABAK1'), sealed.subarray(8)]);
    await expect(openAll(base64, older)).rejects.toThrow(
      expect.objectContaining({ reason: 'failed', message: expect.stringMatching(/not a backup/) }),
    );
    await expect(openAll(base64, Buffer.from('MATA'))).rejects.toThrow(BackupError);
  });

  it('drops the scratch database when the restore fails', async () => {
    await backUp();
    const failing: PgTools = {
      dump: fake.tools.dump,
      async restore(url) {
        fake.seen.restoredInto.push(new URL(url).pathname.slice(1));
        throw new Error('pg_restore failed (exit code 1)');
      },
    };
    await expect(test({ tools: failing })).rejects.toMatchObject({ reason: 'restore_failed' });
    expect(await exists(fake.seen.restoredInto[0] as string)).toBe(false);
  });

  it('fails when the restored counts differ, naming the tables', async () => {
    await backUp();
    // A restore that loses one row of one table, and one that restores nothing.
    const lossy: PgTools = {
      dump: fake.tools.dump,
      async restore(url, dump) {
        await fake.tools.restore(url, dump);
        const client = new pg.Client({ connectionString: url });
        await client.connect();
        await client.query('delete from public.buffcore_migrations where n = 1');
        await client.end();
      },
    };
    await expect(test({ tools: lossy })).rejects.toThrow(
      "The restored row counts differ from the backup's in public.buffcore_migrations.",
    );
    const empty: PgTools = { dump: fake.tools.dump, restore: async () => {} };
    await expect(test({ tools: empty })).rejects.toThrow(
      /in public\.app_migrations, public\.buffcore_jobs, public\.buffcore_migrations, public\.ops_backups, public\.ops_services, public\.ops_switches\.$/,
    );
    const last = (await rows()).at(-1);
    expect(last).toMatchObject({ ok: false, reason: 'counts_differ', counts: {} });
  });

  it('records each failure by its code', async () => {
    await expect(test()).rejects.toMatchObject({ reason: 'no_backup' });
    await expect(backUp({ tools: dumpFails(fake.tools) })).rejects.toMatchObject({
      reason: 'dump_failed',
      message: 'pg_dump stopped',
    });
    const refuses = {
      ...bucket.storage,
      putStream: () => Promise.reject(new Error('Storage put failed')),
    };
    await expect(backUp({ storage: refuses })).rejects.toMatchObject({ reason: 'upload_failed' });
    // Not a step's failure: the uploads could not be listed, then anything else: failed.
    const unlisted = {
      ...bucket.storage,
      list: () => Promise.reject(new Error('Storage list failed')),
    };
    await expect(backUp({ storage: unlisted })).rejects.toMatchObject({ reason: 'dump_failed' });
    const odd: PgTools = { ...fake.tools, dump: () => undefined as never };
    await expect(backUp({ tools: odd })).rejects.toMatchObject({ reason: 'dump_failed' });
    expect(await bucket.storage.list(BACKUP_PREFIX)).toEqual([]);
    const done = await backUp();
    const unreachable = {
      ...bucket.storage,
      get: () => Promise.reject(new Error('Storage get failed: Unreachable')),
    };
    await expect(test({ storage: unreachable })).rejects.toMatchObject({
      reason: 'download_failed',
    });
    // Listed, then gone before it was read.
    await expect(test({ storage: { ...bucket.storage, get: async () => null } })).rejects.toThrow(
      `There is no backup ${done.objectKey} in the bucket: ape backup list lists them.`,
    );
    await bucket.storage.remove(done.objectKey);
    await expect(test()).rejects.toMatchObject({ reason: 'no_backup' });
    expect((await rows()).map((r) => [r.kind, r.reason])).toEqual([
      ['restore_test', 'no_backup'],
      ['backup', 'dump_failed'],
      ['backup', 'upload_failed'],
      ['backup', 'dump_failed'],
      ['backup', 'dump_failed'],
      ['backup', null],
      ['restore_test', 'download_failed'],
      ['restore_test', 'missing_backup'],
      ['restore_test', 'no_backup'],
    ]);
  });

  it('removes backups over 30 days old from the bucket, with a row or without, and old rows', async () => {
    const em = t.app.orm.em.fork();
    const row = (kind: 'backup' | 'restore_test', days: number, objectKey: string | null) =>
      em.insert(OpsBackup, {
        id: uuidv7(),
        kind,
        at: new Date(Date.now() - days * DAY),
        ok: true,
        reason: null,
        objectKey,
        bytes: 1,
        counts: {},
      });
    const named = (name: string) => `${BACKUP_PREFIX}${name}.dump.enc`;
    for (const name of ['old', 'old-row-lost', 'recent', 'no-time']) {
      await bucket.storage.put(named(name), Buffer.from('x'));
    }
    await row('backup', 31, named('old'));
    await row('restore_test', 31, named('old'));
    await row('backup', 29, named('recent'));
    // The bucket says when it stored each: these two, 31 days ago; one it gives no time for.
    const aged: Storage = {
      ...bucket.storage,
      list: async (prefix) =>
        (await bucket.storage.list(prefix)).map((o) => {
          if (o.key.includes('/old')) return { ...o, at: new Date(Date.now() - 31 * DAY) };
          return o.key.includes('no-time') ? { ...o, at: new Date(Number.NaN) } : o;
        }),
    };
    const done = await backUp({ storage: aged });
    expect(done.removed).toBe(2);
    expect(await read(named('old'))).toBeNull();
    expect(await read(named('old-row-lost'))).toBeNull();
    expect(await read(named('recent'))).not.toBeNull();
    expect(await read(named('no-time'))).not.toBeNull();
    expect((await rows()).map((r) => r.objectKey)).toEqual([named('recent'), done.objectKey]);
  });

  describe('restoring into a new database', () => {
    /** Databases a test may have made: each is dropped after it. */
    const made: string[] = [];
    const newName = (tag: string) => {
      const name = `s8b_${tag}_${randomBytes(4).toString('hex')}`;
      made.push(name);
      return name;
    };
    const restore = (into: string, overrides: Parameters<typeof options>[0] = {}, named?: string) =>
      restoreBackup(t.app.env, {
        ...options(overrides),
        into,
        ...(named ? { objectKey: named } : {}),
      });
    const admin = () => t.app.orm.em.fork();
    const live = () => new URL(t.app.env.DATABASE_URL).pathname.slice(1);
    /** Which of these names a database has. The server is shared: other databases come and go. */
    const databases = async (names: string[]) =>
      (await admin().execute<{ name: string }[]>('select datname as name from pg_database'))
        .map((d) => d.name)
        .filter((name) => names.includes(name))
        .sort();
    const urlOf = (database: string) => {
      const url = new URL(t.app.env.DATABASE_URL);
      url.pathname = `/${database}`;
      return url.toString();
    };
    const query = async (database: string, sql: string) => {
      const client = new pg.Client({ connectionString: urlOf(database) });
      await client.connect();
      try {
        return (await client.query(sql)).rows;
      } finally {
        await client.end();
      }
    };
    const addSwitch = () =>
      admin().execute(
        `insert into ops_switches (key, off, changed_at, changed_by) values (?, true, now(), 'test')`,
        [`made-up-${randomBytes(4).toString('hex')}`],
      );

    afterEach(async () => {
      for (const name of made.splice(0)) {
        await admin().execute(`drop database if exists ${name} with (force)`);
      }
    });

    it('restores the newest into the database it makes, finds the same counts, and leaves it', async () => {
      const first = await backUp();
      const newest = await backUp();
      const name = newName('newest');
      const done = await restore(name);
      expect(done).toMatchObject({ objectKey: newest.objectKey, database: name });
      expect(fake.seen.restoredInto).toEqual([name]);
      expect(fake.seen.existed).toEqual([true]);
      expect(await exists(name)).toBe(true);
      expect(await exists(live())).toBe(true);
      const backup = (await rows())[1];
      expect(Math.abs(done.backupAt.getTime() - keyTime(newest.objectKey))).toBeLessThan(60_000);
      expect(Math.abs(done.backupAt.getTime() - (backup?.at.getTime() as number))).toBeLessThan(
        60_000,
      );
      expect(done.tables).toBe(Object.keys(backup?.counts ?? {}).length);
      // A restore writes no row: its outcome is what the command says.
      expect((await rows()).map((r) => r.objectKey)).toEqual([first.objectKey, newest.objectKey]);
    });

    it('puts back the uploads the bucket lost, never over one it has', async () => {
      await bucket.storage.put('uploads/lost/processed', Buffer.from(MARKER));
      await bucket.storage.put('uploads/kept/processed', Buffer.from('kept'));
      try {
        await backUp();
        await bucket.storage.remove('uploads/lost/processed');
        await bucket.storage.put('uploads/kept/processed', Buffer.from('changed since'));
        const done = await restore(newName('files'));
        expect(done).toMatchObject({ files: 2, filesPutBack: 1 });
        expect((await read('uploads/lost/processed'))?.toString()).toBe(MARKER);
        expect((await read('uploads/kept/processed'))?.toString()).toBe('changed since');
      } finally {
        await bucket.storage.removePrefix('uploads/');
      }
    });

    it('puts back the volumes that are empty or missing, never over one that holds data', async () => {
      const fake = fakeVolumes({
        counter: Buffer.from('counter tar'),
        cache: Buffer.from('cache tar'),
      });
      await backUp({ volumes: fake.volumes });
      fake.data.counter = null;
      fake.data.cache = Buffer.from('written since');
      const done = await restore(newName('volumes'), { volumes: fake.volumes });
      expect(done).toMatchObject({ volumes: 2, volumesPutBack: 1 });
      expect(fake.seen.putBack).toEqual(['counter']);
      const now = (name: string) => fake.data[name]?.toString();
      expect(now('counter')).toBe('counter tar');
      expect(now('cache')).toBe('written since');
    });

    it('restores the backup it is named, and refuses one that is not a backup that worked', async () => {
      const older = await backUp();
      await addSwitch();
      await backUp();
      const name = newName('older');
      const done = await restore(name, {}, older.objectKey);
      expect(done.objectKey).toBe(older.objectKey);
      const [switches] = await query(name, 'select count(*)::int as n from ops_switches');
      const [olderRow] = await rows();
      expect(switches?.n).toBe(olderRow?.counts?.['public.ops_switches']);
      const unknown = newName('unknown');
      await expect(restore(unknown, {}, `${BACKUP_PREFIX}none.dump.enc`)).rejects.toMatchObject({
        reason: 'missing_backup',
        message: `There is no backup ${BACKUP_PREFIX}none.dump.enc in the bucket: ape backup list lists them.`,
      });
      expect(await exists(unknown)).toBe(false);
    });

    it('refuses a name that is not plain, the live one, a restore test’s or one taken, before anything changes', async () => {
      await backUp();
      const taken = newName('taken');
      await admin().execute(`create database ${taken}`);
      await query(taken, `create table kept (v text); insert into kept values ('${MARKER}')`);
      const refused: [string, RegExp][] = [
        ['Upper', /is not a plain database name/],
        ['1st', /is not a plain database name/],
        ['a-b', /is not a plain database name/],
        ['a"; drop database x; --', /is not a plain database name/],
        ['', /is not a plain database name/],
        [`a${'b'.repeat(63)}`, /is not a plain database name/],
        [live(), /is the live database: a restore goes into a new one/],
        [`${live()}_restore_0123456789`, /are for ape backup test, which drops them/],
        [taken, /already exists: a restore goes only into a new one/],
      ];
      const before = await databases([...refused.map(([name]) => name), 'x']);
      expect(before).toEqual([live(), taken].sort());
      for (const [name, why] of refused) {
        await expect(restore(name)).rejects.toThrow(why);
      }
      expect(await databases([...refused.map(([name]) => name), 'x'])).toEqual(before);
      expect(fake.seen.restoredInto).toEqual([]);
      expect((await rows()).map((r) => r.kind)).toEqual(['backup']);
      expect(await query(taken, 'select v from kept')).toEqual([{ v: MARKER }]);
    });

    it('refuses a missing or wrong key before the database is made, never showing it', async () => {
      await backUp();
      const name = newName('key');
      const short = randomBytes(16).toString('base64');
      // Whether the database was there while the backup was read: it must not be, even for a moment.
      const madeYet: boolean[] = [];
      const watched = {
        ...bucket.storage,
        async get(key: string) {
          madeYet.push(await exists(name));
          return bucket.storage.get(key);
        },
      };
      for (const [key, reason] of [
        [undefined, 'bad_key'],
        [short, 'bad_key'],
        [OTHER_KEY, 'wrong_key'],
      ] as const) {
        const error = await restore(name, { key, storage: watched }).catch((e: unknown) => e);
        expect(error).toMatchObject({ reason });
        if (key) expect((error as Error).message).not.toContain(key);
      }
      expect(madeYet).toEqual([false]);
      expect(await exists(name)).toBe(false);
      expect(fake.seen.restoredInto).toEqual([]);
      expect((await rows()).map((r) => [r.kind, r.reason])).toEqual([['backup', null]]);
      const all = JSON.stringify(await admin().execute('select row_to_json(b) from ops_backups b'));
      for (const key of [KEY, OTHER_KEY]) expect(all).not.toContain(key);
    });

    it('drops the database it made when the restore fails partway, and says why', async () => {
      await backUp();
      const failing: PgTools = {
        dump: fake.tools.dump,
        restore: () => Promise.reject(new Error('pg_restore failed (exit code 1)')),
      };
      const broken = newName('broken');
      await expect(restore(broken, { tools: failing })).rejects.toMatchObject({
        reason: 'restore_failed',
      });
      expect(await exists(broken)).toBe(false);
      const empty: PgTools = { dump: fake.tools.dump, restore: async () => {} };
      const short = newName('short');
      await expect(restore(short, { tools: empty })).rejects.toMatchObject({
        reason: 'counts_differ',
      });
      expect(await exists(short)).toBe(false);
    });

    it('drops nothing it did not make: a name taken while it ran fails, and that database stays', async () => {
      await backUp();
      const name = newName('race');
      // Someone makes the database while the backup downloads.
      const racing = {
        ...bucket.storage,
        async get(key: string) {
          await admin().execute(`create database ${name}`);
          await query(name, `create table kept (v text); insert into kept values ('${MARKER}')`);
          return bucket.storage.get(key);
        },
      };
      await expect(restore(name, { storage: racing })).rejects.toMatchObject({
        reason: 'restore_failed',
      });
      expect(fake.seen.restoredInto).toEqual([]);
      expect(await query(name, 'select v from kept')).toEqual([{ v: MARKER }]);
    });

    it('lists the backups in the bucket newest first, a backup whose row was lost too', async () => {
      expect(await listBackups(bucket.storage)).toEqual([]);
      const first = await backUp();
      await expect(backUp({ tools: dumpFails(fake.tools) })).rejects.toThrow();
      await test();
      const newest = await backUp();
      await admin().execute('truncate ops_backups');
      const listed = await listBackups(bucket.storage);
      expect(listed.map(({ objectKey, bytes }) => [objectKey, bytes])).toEqual([
        [newest.objectKey, newest.bytes],
        [first.objectKey, first.bytes],
      ]);
      expect(listed[0]?.at).toBeInstanceOf(Date);
    });

    it('restores with the live database gone: the bucket, the key and a Postgres server', async () => {
      const older = await backUp();
      await addSwitch();
      const newest = await backUp();
      // The live database is lost with its rows: DATABASE_URL names one the server doesn't have.
      await admin().execute('truncate ops_backups');
      const lost = newName('lost');
      const gone = { ...t.app.env, DATABASE_URL: urlOf(lost) };
      const into = (name: string, overrides: Parameters<typeof options>[0] = {}) =>
        restoreBackup(gone, { ...options(overrides), into: name });
      expect((await listBackups(bucket.storage)).map((b) => b.objectKey)).toEqual([
        newest.objectKey,
        older.objectKey,
      ]);
      const name = newName('fresh');
      const done = await into(name);
      expect(done).toMatchObject({ objectKey: newest.objectKey, database: name });
      expect(fake.seen.restoredInto).toEqual([name]);
      expect(await exists(name)).toBe(true);
      // Still refused before anything changes: the live name, one taken, and another key.
      await expect(into(lost)).rejects.toThrow(/is the live database/);
      await expect(into(name)).rejects.toThrow(/already exists/);
      const other = newName('other');
      await expect(into(other, { key: OTHER_KEY })).rejects.toMatchObject({ reason: 'wrong_key' });
      expect(await exists(other)).toBe(false);
      expect(await exists(lost)).toBe(false);
      expect(fake.seen.restoredInto).toEqual([name]);
      expect(await rows()).toEqual([]);
    });
  });

  describe('in Status', () => {
    const lines = async () => (await opsStatus({ app: t.app })).backups;
    const at = (row: { kind: 'backup' | 'restore_test'; ok: boolean; ago: number }) =>
      t.app.orm.em.fork().insert(OpsBackup, {
        id: uuidv7(),
        kind: row.kind,
        at: new Date(Date.now() - row.ago),
        ok: row.ok,
        reason: row.ok ? null : 'wrong_key',
        objectKey: null,
        bytes: null,
        counts: null,
      });

    it('shows unknown when none ran, never healthy', async () => {
      expect(await lines()).toEqual([
        { kind: 'backup', state: 'unknown', lastRunAt: null, lastOkAt: null, reason: null },
        { kind: 'restore_test', state: 'unknown', lastRunAt: null, lastOkAt: null, reason: null },
      ]);
    });

    it('shows the last backup and restore test that worked as healthy', async () => {
      await backUp();
      await test();
      const [backup, restore] = await lines();
      expect(backup).toMatchObject({ kind: 'backup', state: 'healthy', reason: null });
      expect(backup?.lastRunAt).toBe(backup?.lastOkAt);
      expect(restore).toMatchObject({ kind: 'restore_test', state: 'healthy', reason: null });
    });

    it('shows a failed last run as down with its reason and the last that worked', async () => {
      await at({ kind: 'restore_test', ok: true, ago: 2 * DAY });
      await at({ kind: 'restore_test', ok: false, ago: DAY });
      const [, restore] = await lines();
      expect(restore).toMatchObject({ state: 'down', reason: 'wrong_key' });
      expect(Date.parse(restore?.lastOkAt as string)).toBeLessThan(
        Date.parse(restore?.lastRunAt as string),
      );
    });

    it('shows a late backup or restore test as degraded', async () => {
      await at({ kind: 'backup', ok: true, ago: 3 * DAY });
      await at({ kind: 'restore_test', ok: true, ago: 6 * DAY });
      expect((await lines()).map((l) => l.state)).toEqual(['degraded', 'healthy']);
      await t.app.orm.em.fork().nativeDelete(OpsBackup, { kind: 'restore_test' });
      await at({ kind: 'restore_test', ok: true, ago: 9 * DAY });
      expect((await lines()).map((l) => l.state)).toEqual(['degraded', 'degraded']);
    });
  });

  it('round-trips its migrations', async () => {
    const em = t.app.orm.em.fork();
    await backUp();
    await test();
    await em.insert(OpsBackup, { id: uuidv7(), kind: 'restore', at: new Date(), ok: true });
    // Going down forgets the restores, which the older check refuses.
    expect(await migrateDown(em, t.app.migrationSets())).toBe('ops/0005-backup-restores');
    expect((await rows()).map((r) => r.kind)).toEqual(['backup', 'restore_test']);
    await expect(
      em.insert(OpsBackup, { id: uuidv7(), kind: 'restore', at: new Date(), ok: true }),
    ).rejects.toThrow(/ops_backups_kind_check/);
    expect(await migrateDown(em, t.app.migrationSets())).toBe('ops/0004-backups');
    const [gone] = await em.execute("select to_regclass('ops_backups') as name");
    expect(gone?.name).toBeNull();
    expect(await migrateUp(em, t.app.migrationSets())).toEqual([
      'ops/0004-backups',
      'ops/0005-backup-restores',
    ]);
    expect(await rows()).toEqual([]);
  });
});

describe("a backup's parts, read in order (no database)", () => {
  const json = (value: object) => Buffer.from(JSON.stringify(value));
  const tar = Buffer.from('a tar');
  const listed = (key: string, bytes: number) => json([{ key, bytes }]);
  /** Read these parts (those after the manifest) as a restore does, each read to its end. */
  const readAll = (made: [string, Buffer][]) =>
    readParts(
      {
        objectKey: 'backups/crafted',
        at: new Date(),
        counts: {},
        parts: (async function* () {
          for (const [name, bytes] of made) yield { name, body: stream(bytes) };
        })(),
      },
      async (body) => void (await whole(body)),
      async (_key, body) => (await whole(body)).length,
      async (_name, body) => void (await whole(body)),
    );
  const notWhole = { reason: 'failed', message: expect.stringMatching(/is not whole/) };

  it('takes the database, the uploads and their list, then the volumes and theirs', async () => {
    const read = await readAll([
      ['database', Buffer.from('dump')],
      ['uploads/a/processed', Buffer.from('a file')],
      ['files', listed('uploads/a/processed', 6)],
      ['volumes/counter', tar],
      ['volumes', listed('volumes/counter', 5)],
    ]);
    expect(read).toEqual({
      files: [{ key: 'uploads/a/processed', bytes: 6 }],
      volumes: [{ key: 'volumes/counter', bytes: 5 }],
    });
    // A backup made before volumes ends at its files.
    const before = await readAll([
      ['database', Buffer.from('dump')],
      ['files', json([])],
    ]);
    expect(before).toEqual({ files: [], volumes: [] });
  });

  it('fails a part out of its order, or missing, as not whole', async () => {
    const database: [string, Buffer] = ['database', Buffer.from('dump')];
    const files: [string, Buffer] = ['files', json([])];
    for (const made of [
      [database],
      [files],
      [database, ['other/x', tar], files],
      [database, files, files],
      [database, files, ['volumes/counter', tar]],
      [database, ['volumes/counter', tar], files],
      [database, files, ['volumes', json([])], ['volumes', json([])]],
    ] as [string, Buffer][][]) {
      await expect(readAll(made)).rejects.toMatchObject(notWhole);
    }
  });

  it('fails uploads or volumes whose sizes differ from their lists, naming each', async () => {
    const database: [string, Buffer] = ['database', Buffer.from('dump')];
    await expect(
      readAll([
        database,
        ['uploads/a/processed', Buffer.from('a file')],
        [
          'files',
          json([
            { key: 'uploads/a/processed', bytes: 99 },
            { key: 'uploads/b/processed', bytes: 1 },
          ]),
        ],
      ]),
    ).rejects.toMatchObject({
      reason: 'counts_differ',
      message:
        "The restored files differ from the backup's in uploads/a/processed, uploads/b/processed.",
    });
    await expect(
      readAll([
        database,
        ['files', json([])],
        ['volumes/counter', tar],
        ['volumes', listed('volumes/counter', 9)],
      ]),
    ).rejects.toMatchObject({
      reason: 'counts_differ',
      message: "The restored volumes differ from the backup's in volumes/counter.",
    });
  });
});
