import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { defineProduct } from '@buffcore/config';
import { buffcoreModules } from '@buffcore/modules';
import { closeAuth } from '@buffcore/modules/identity';
import {
  BACKUP_PREFIX,
  BackupError,
  openBackupParts,
  opsStatus,
  type PgTools,
  restoreBackup,
  runBackup,
  testBackup,
} from '@buffcore/modules/ops';
import { BUFFCORE_VERSION } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { createTestStorage } from '@buffcore/storage/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { listLines, refuseRehearsalName, switchLines, testResult } from './commands/backup.ts';
import { backupMigrations, rehearseMigrations } from './commands/backup-migrations.ts';
import {
  dockerArgs,
  pgEnv,
  pgTools,
  postgresImage,
  runTool,
  toolStream,
} from './commands/pg-tools.ts';
import { volumeTools } from './commands/services/volumes.ts';
import { findRoot } from './project.ts';

describe('the Postgres tools in Docker', () => {
  it('passes the connection by name only, never on the command line', () => {
    const url = 'postgres://some-user:p%40ss@localhost:4332/some_db?sslmode=disable';
    const env = pgEnv(url, 'win32');
    expect(env).toEqual({
      PGHOST: 'host.docker.internal',
      PGPORT: '4332',
      PGUSER: 'some-user',
      PGPASSWORD: 'p@ss',
      PGDATABASE: 'some_db',
      PGSSLMODE: 'disable',
    });
    const args = dockerArgs('pg:18', env, ['pg_dump', '-Fc'], 'win32');
    expect(args.join(' ')).toBe(
      'run --rm -i --log-driver none -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGSSLMODE pg:18 pg_dump -Fc',
    );
    expect(args.join(' ')).not.toContain('p@ss');
  });

  it('shares the host network on Linux, and leaves a remote host as it is', () => {
    expect(pgEnv('postgres://u:p@127.0.0.1/db', 'linux')).toMatchObject({
      PGHOST: '127.0.0.1',
      PGPORT: '5432',
    });
    expect(pgEnv('postgres://u:p@[::1]:6000/db', 'darwin').PGHOST).toBe('host.docker.internal');
    expect(pgEnv('postgres://u:p@db.example.test:5432/db', 'win32').PGHOST).toBe('db.example.test');
    expect(dockerArgs('pg:18', {}, ['psql'], 'linux')).toContain('host');
  });

  it("uses the product's Postgres image", () => {
    expect(postgresImage(findRoot())).toMatch(/^pgvector\/pgvector:.*pg18$/);
  });

  it('streams a tool’s input and output, and stops it when its input fails', {
    timeout: 60_000,
  }, async () => {
    const image = postgresImage(findRoot());
    const url = 'postgres://u:p@localhost:5432/db';
    const out: Buffer[] = [];
    async function* lines() {
      for (let i = 0; i < 3; i++) yield Buffer.from(`line ${i}\n`);
    }
    for await (const chunk of toolStream(image, url, ['cat'], lines())) out.push(chunk);
    expect(Buffer.concat(out).toString()).toBe('line 0\nline 1\nline 2\n');
    async function* broken() {
      yield Buffer.from('a part\n');
      throw new BackupError('download_failed', 'Storage get failed: Unreachable');
    }
    const run = async () => {
      for await (const _ of toolStream(image, url, ['cat'], broken()));
    };
    await expect(run()).rejects.toMatchObject({ reason: 'download_failed' });
    await expect(runTool(image, url, ['sh', '-c', 'exit 3'])).rejects.toThrow(
      /^sh failed \(exit code 3\) on .*: it can quote a row\.$/,
    );
  });
});

describe('what ape backup test --json says', () => {
  it('answers the same keys whether it worked or not, never the key', () => {
    const worked = testResult(
      {
        objectKey: 'backups/a.dump.enc',
        tables: 9,
        files: 2,
        fileBytes: 30,
        volumes: 1,
        volumeBytes: 10240,
      },
      1200,
    );
    expect(worked).toEqual({
      ok: true,
      objectKey: 'backups/a.dump.enc',
      tables: 9,
      files: 2,
      fileBytes: 30,
      volumes: 1,
      volumeBytes: 10240,
      reason: null,
      error: null,
      ms: 1200,
    });
    const failed = testResult(
      { error: new BackupError('wrong_key', 'APE_BACKUP_KEY does not open the backup.') },
      5,
    );
    expect(Object.keys(failed)).toEqual(Object.keys(worked));
    expect(failed).toMatchObject({ ok: false, reason: 'wrong_key', objectKey: null });
    expect(testResult({ error: new Error('database down') }, 5)).toMatchObject({
      reason: 'failed',
      error: 'database down',
    });
    expect(testResult({ error: 'odd' }, 5).error).toBe('odd');
  });
});

describe('what list and restore say', () => {
  const at = new Date('2026-10-13T06:10:00Z');
  const when = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(
    at,
  );

  it("refuses a migration rehearsal copy's name for a restore, which the next rehearsal would drop", () => {
    const live = `postgres://u:p@localhost:5432/${'s'.repeat(45)}`;
    expect(() => refuseRehearsalName(live, `${'s'.repeat(40)}_rehearsal_x`)).toThrow(
      /are for ape backup test, which drops them/,
    );
    expect(() => refuseRehearsalName(live, 'shop_copy')).not.toThrow();
  });

  it('lists the backups in columns: when, size and object', () => {
    expect(listLines([])).toEqual(['No backups in the bucket yet: run ape backup.']);
    const lines = listLines([
      { at, objectKey: 'backups/b.dump.enc', bytes: 1_234_567 },
      { at, objectKey: 'backups/a.dump.enc', bytes: 98_765_432 },
    ]);
    expect(lines).toEqual([
      `${when}  1.2 MB   backups/b.dump.enc`,
      `${when}  98.8 MB  backups/a.dump.enc`,
    ]);
  });

  it('says how to switch, with the new address and never the password', () => {
    const lines = switchLines('postgres://some-user:p%40ss-word@localhost:4332/live_db', {
      objectKey: 'backups/b.dump.enc',
      backupAt: at,
      database: 'live_db_0913',
      tables: 42,
      files: 3,
      filesPutBack: 1,
      volumes: 2,
      volumesPutBack: 1,
    });
    const text = lines.join('\n');
    expect(text).toContain('Of its 3 files, 1 the bucket no longer had is back');
    expect(text).toContain('Of its 2 volumes, 1 that was empty or missing is back');
    const one = {
      objectKey: 'k',
      backupAt: at,
      database: 'd',
      tables: 1,
      files: 0,
      filesPutBack: 0,
    };
    const said = (volumes: number, volumesPutBack: number) =>
      switchLines('postgres://u@localhost/live', { ...one, volumes, volumesPutBack })[1];
    expect(said(1, 1)).toBe('Its 1 volume was empty or missing, and is back.');
    expect(said(2, 0)).toBe('Its 2 volumes held data, and are not changed.');
    expect(text).toContain('postgres://some-user:****@localhost:4332/live_db_0913');
    expect(text).toContain('all 42 tables match');
    expect(text).toContain(`after the backup (${when})`);
    expect(text).toContain('ape migrate');
    expect(text).toContain("Restart the API, the worker and the product's processes");
    expect(text).toContain('The old database, live_db, is not changed');
    expect(text).not.toContain('p%40ss');
    expect(text).not.toContain('p@ss');
  });
});

const KEY = randomBytes(32).toString('base64');
const OTHER_KEY = randomBytes(32).toString('base64');
/** A switch only this test's database has: it comes back from the restore, never readable in the bucket. */
const MARKER = `made-up-marker-${randomBytes(6).toString('hex')}`;
/** A made-up upload larger than one part of a streamed object (8 MiB). */
const UPLOAD = randomBytes(9 * 1024 * 1024);
const product = defineProduct({
  name: 'test',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
});

const rehearsalMigration = {
  module: 'rehearsal_probe',
  scope: 'app' as const,
  migrations: [
    {
      name: '001_next',
      up: "create table rehearsal_probe (value text);\ninsert into rehearsal_probe values ('made-up-private-row');",
      down: 'drop table rehearsal_probe;',
    },
  ],
};

// Docker, a whole app's migrations and a restore: room for a busy machine.
describe('backups against the dev stack (Docker, Postgres, RustFS)', { timeout: 60_000 }, () => {
  let t: TestApp;
  let bucket: Awaited<ReturnType<typeof createTestStorage>>;
  let tools: PgTools;
  const restoredInto: string[] = [];
  const found: string[] = [];
  /** The database the restore makes and leaves: dropped at the end. */
  const into = `copy_${randomBytes(5).toString('hex')}`;
  const live = () => new URL(t.app.env.DATABASE_URL).pathname.slice(1);
  const options = (key: string) => ({ key, storage: bucket.storage, tools });
  const addSwitch = (key: string) =>
    t.app.orm.em
      .fork()
      .execute(
        `insert into ops_switches (key, off, changed_at, changed_by) values (?, true, now(), 'test')`,
        [key],
      );

  beforeAll(async () => {
    t = await createTestApp({ modules: buffcoreModules(product), product });
    bucket = await createTestStorage();
    const image = postgresImage(findRoot());
    const real = pgTools(findRoot());
    tools = {
      // A row written while the dump runs is not in the backup: the dump is the counts' snapshot.
      async *dump(url, snapshot) {
        await addSwitch(`${MARKER}-later`);
        yield* real.dump(url, snapshot);
      },
      // Note where each restore went, and what it brought back.
      async restore(url, dump) {
        restoredInto.push(new URL(url).pathname.slice(1));
        await real.restore(url, dump);
        const sql = `select key from ops_switches where key like '${MARKER}%'`;
        found.push((await runTool(image, url, ['psql', '-tAc', sql])).toString().trim());
      },
    };
    await addSwitch(MARKER);
    // An upload of more than one storage part: it streams in and back out, never whole.
    await bucket.storage.put('uploads/made-up/processed', UPLOAD);
  }, 60_000);
  afterAll(async () => {
    await t?.app.orm.em.fork().execute(`drop database if exists ${into} with (force)`);
    await bucket?.drop();
    if (t) await closeAuth(t.app);
    await t?.close();
  }, 60_000);

  it('lands a backup in RustFS encrypted, and Status shows it', async () => {
    const done = await runBackup({ app: t.app }, options(KEY));
    expect(done.objectKey.startsWith(BACKUP_PREFIX)).toBe(true);
    expect(done.tables).toBeGreaterThan(20);
    const stream = await bucket.storage.get(done.objectKey);
    const stored = Buffer.from(await new Response(stream).arrayBuffer());
    expect(stored.length).toBe(done.bytes);
    expect(stored.subarray(0, 8).toString()).toBe('BUFFBAK3');
    expect(done.files).toBe(1);
    expect(done.bytes).toBeGreaterThan(UPLOAD.length);
    for (const plain of ['PGDMP', MARKER, 'ops_switches', UPLOAD.subarray(0, 32)])
      expect(stored.includes(plain)).toBe(false);
    const parts: { name: string; bytes: Buffer }[] = [];
    async function* from() {
      yield stored;
    }
    for await (const { name, body } of openBackupParts(Buffer.from(KEY, 'base64'), from())) {
      const chunks: Uint8Array[] = [];
      for await (const chunk of body) chunks.push(chunk);
      parts.push({ name, bytes: Buffer.concat(chunks) });
    }
    expect(parts.map((p) => p.name)).toEqual([
      'manifest',
      'database',
      'uploads/made-up/processed',
      'files',
      'volumes',
    ]);
    expect(parts[1]?.bytes.subarray(0, 5).toString()).toBe('PGDMP');
    expect(JSON.parse(parts[0]?.bytes.toString() as string).counts['public.ops_switches']).toBe(1);
    expect(Buffer.compare(parts[2]?.bytes as Buffer, UPLOAD)).toBe(0);
    const { backups } = await opsStatus({ app: t.app });
    expect(backups.map((b) => [b.kind, b.state])).toEqual([
      ['backup', 'healthy'],
      ['restore_test', 'unknown'],
    ]);
  });

  it('restores it into a scratch database, the counts match, and the scratch is gone', async () => {
    const done = await testBackup({ app: t.app }, options(KEY));
    expect(done.tables).toBeGreaterThan(20);
    expect(done).toMatchObject({ files: 1, fileBytes: UPLOAD.length });
    expect(restoredInto).toHaveLength(1);
    expect(restoredInto[0]).not.toBe(live());
    expect(found).toEqual([MARKER]);
    const scratch = await t.app.orm.em
      .fork()
      .execute('select 1 from pg_database where datname = ?', [restoredInto[0]]);
    expect(scratch).toHaveLength(0);
    const { backups } = await opsStatus({ app: t.app });
    expect(backups.map((b) => [b.kind, b.state])).toEqual([
      ['backup', 'healthy'],
      ['restore_test', 'healthy'],
    ]);
  });

  it('fails honestly with a wrong key, restores nothing, and Status shows it', async () => {
    const error = await testBackup({ app: t.app }, options(OTHER_KEY)).catch((e: unknown) => e);
    expect((error as Error).message).toBe(
      'APE_BACKUP_KEY does not open the backup: it was made with another key, or changed since.',
    );
    expect(restoredInto).toHaveLength(1);
    const { backups } = await opsStatus({ app: t.app });
    expect(backups[1]).toMatchObject({ kind: 'restore_test', state: 'down', reason: 'wrong_key' });
    expect(backups[1]?.lastOkAt).not.toBeNull();
  });

  it('restores it with the live database gone, into a new database it leaves, the counts matching', async () => {
    // The live database is lost with its rows: DATABASE_URL names one the server doesn't have.
    await t.app.orm.em.fork().execute('truncate ops_backups');
    const url = new URL(t.app.env.DATABASE_URL);
    url.pathname = `/gone_${randomBytes(5).toString('hex')}`;
    const env = { ...t.app.env, DATABASE_URL: url.toString() };
    const done = await restoreBackup(env, { ...options(KEY), into });
    expect(done.database).toBe(into);
    expect(done.tables).toBeGreaterThan(20);
    expect(restoredInto.at(-1)).toBe(into);
    expect(found.at(-1)).toBe(MARKER);
    const exists = async (name: string) =>
      (await t.app.orm.em.fork().execute('select 1 from pg_database where datname = ?', [name]))
        .length > 0;
    expect(await exists(into)).toBe(true);
    expect(await exists(url.pathname.slice(1))).toBe(false);
  });

  it('rehearses a pending migration on the real backup without changing live tables or bucket objects', async () => {
    const backups = { ...options(KEY), tools: pgTools(findRoot()) };
    await runBackup({ app: t.app }, backups);
    const em = t.app.orm.em.fork();
    const liveState = () =>
      Promise.all([
        em.execute('select * from buffcore_migrations order by module, name'),
        em.execute('select * from app_migrations order by module, name'),
        em.execute('select schemaname, tablename from pg_catalog.pg_tables order by 1, 2'),
        // A write to a live table, such as a backup's own row, would show here.
        em.execute('select count(*)::int as backups from ops_backups'),
      ]);
    const before = await liveState();
    const objects = await bucket.storage.list('');
    const app = {
      ...t.app,
      migrationSets: () => [...t.app.migrationSets(), rehearsalMigration],
    };
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const exitCode = process.exitCode;
    try {
      await backupMigrations(() => rehearseMigrations(app, backups), { json: true });
      expect(log).toHaveBeenCalledOnce();
      expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toEqual({
        ok: true,
        ms: expect.any(Number),
        counts: expect.objectContaining({ 'public.rehearsal_probe': 1 }),
      });
      expect(JSON.stringify(log.mock.calls)).not.toContain('made-up-private-row');
      expect(await liveState()).toEqual(before);
      expect(await bucket.storage.list('')).toEqual(objects);
      expect(
        await em.execute('select datname from pg_database where starts_with(datname::text, ?)', [
          `${live().slice(0, 40)}_rehearsal_`,
        ]),
      ).toEqual([]);
    } finally {
      log.mockRestore();
      process.exitCode = exitCode;
    }
  });

  it("holds a container's volume: the restore test unpacks it, and a restore puts it back once lost", async () => {
    const name = `w6b-${randomBytes(4).toString('hex')}`;
    const volume = `${name}-counter`;
    const image = postgresImage(findRoot());
    const docker = (...args: string[]) => spawnSync('docker', args, { encoding: 'utf8' });
    const inVolume = (command: string) =>
      docker('run', '--rm', '-v', `${volume}:/data`, image, 'sh', '-c', command).stdout.trim();
    const counter = {
      name: 'counter',
      build: 'services/counter',
      health: ['true'],
      volume: '/data',
      size: { cpus: 0.25, memoryMb: 64 },
    };
    const volumes = volumeTools({ name, processes: [counter] }, () => image);
    const second = `copy_${randomBytes(5).toString('hex')}`;
    try {
      inVolume('echo 41 > /data/count');
      const done = await runBackup(
        { app: t.app },
        { ...options(KEY), tools: pgTools(findRoot()), volumes },
      );
      expect(done.volumes).toBe(1);
      const tested = await testBackup(
        { app: t.app },
        { ...options(KEY), tools: pgTools(findRoot()), volumes },
      );
      expect(tested).toMatchObject({ volumes: 1, volumeBytes: 10_240 });
      // The container's data is lost: the restore brings it back with the database.
      docker('volume', 'rm', '-f', volume);
      const restored = await restoreBackup(t.app.env, {
        ...options(KEY),
        tools: pgTools(findRoot()),
        volumes,
        into: second,
      });
      expect(restored).toMatchObject({ volumes: 1, volumesPutBack: 1 });
      expect(inVolume('cat /data/count')).toBe('41');
    } finally {
      docker('volume', 'rm', '-f', volume);
      await t.app.orm.em.fork().execute(`drop database if exists ${second} with (force)`);
    }
  });
});
