import { randomBytes } from 'node:crypto';
import type { BackupFailure } from '@buffcore/contracts/ops';
import { uuidv7 } from '@buffcore/db';
import type { App, Ctx } from '@buffcore/server';
import type { Storage } from '@buffcore/storage';
import pg from 'pg';
import { BackupError, guarded, step } from './backup-error.ts';
import { part, sealStream } from './backup-format.ts';
import { type BACKUP_RUN_KINDS, OpsBackup } from './entities.ts';

/**
 * Backups (`ape backup`). A backup is the whole database (`pg_dump`), every upload in the bucket
 * and the volume of each container the product declares, sealed with what a restore checks itself
 * against (when it was taken, each table's row count, each upload's and volume's size), encrypted under `APE_BACKUP_KEY` and stored under `backups/` in the
 * bucket (`backup-format.ts`); after each backup, those over 30 days old are removed. A backup
 * needs nothing else to be listed or restored (`restore.ts`): the bucket, the key and a Postgres
 * server. Each run writes a row in `ops_backups`, which Status reads (`status.ts`).
 *
 * The rules: the key reaches no log, error, audit or database row; the dump and the files stream
 * through, a part at a time, never whole in memory or on disk, and are stored only encrypted; a
 * restore goes only into a database it made, never the live one.
 */

/** Where backups live in the bucket. */
export const BACKUP_PREFIX = 'backups/';
/** The uploads a backup holds: every object under this prefix. */
export const UPLOADS_PREFIX = 'uploads/';
/** A container's volume in a backup: `volumes/<process>`, its files as one tar. */
export const VOLUMES_PREFIX = 'volumes/';
/** Backups older than this are removed after the next backup. */
export const BACKUP_KEEP_DAYS = 30;

/** `pg_dump` and `pg_restore` from the product's Postgres image (`@buffcore/cli`'s `backup.ts`). */
export interface PgTools {
  /** The database at `url` as a custom-format dump, as of an exported snapshot, as it comes. */
  dump(url: string, snapshot: string): AsyncIterable<Uint8Array>;
  /** Restore a dump, read as it comes, into the empty database at `url`. */
  restore(url: string, dump: AsyncIterable<Uint8Array>): Promise<void>;
}

/**
 * The volumes of the product's containers, through Docker (`@buffcore/cli`'s `volumes.ts`), each
 * named by its process. Each is a tar as it streams; a tool that fails throws.
 */
export interface VolumeTools {
  /** The processes whose volumes a backup holds. */
  names: readonly string[];
  /** A volume's files as a tar, as they come; null when it doesn't exist yet. */
  read(name: string): Promise<AsyncIterable<Uint8Array> | null>;
  /** Unpack a tar, read to its end, into a scratch volume, then remove it (`ape backup test`). */
  check(name: string, tar: AsyncIterable<Uint8Array>): Promise<void>;
  /** Unpack a tar, read to its end, into the volume when it is empty or missing; whether it did. */
  putBack(name: string, tar: AsyncIterable<Uint8Array>): Promise<boolean>;
}

export interface BackupOptions {
  /** `APE_BACKUP_KEY` as it is set: 32 random bytes, base64. */
  key: string | undefined;
  storage: Storage;
  tools: PgTools;
  /** The containers' volumes; a product without any leaves it out. */
  volumes?: VolumeTools;
}

/** The backup key. Its own: never the field-encryption key, which the server holds. */
export function backupKey(value: string | undefined, encryptionKey: string): Buffer {
  const key = Buffer.from(value ?? '', 'base64');
  if (key.length !== 32) {
    throw new BackupError(
      'bad_key',
      'APE_BACKUP_KEY must be 32 random bytes, base64-encoded (make one with `node -e "console.log(crypto.randomBytes(32).toString(\'base64\'))"` and keep a copy offline: without it no backup can be read).',
    );
  }
  if (key.equals(Buffer.from(encryptionKey, 'base64'))) {
    throw new BackupError(
      'bad_key',
      'APE_BACKUP_KEY must not be APE_ENCRYPTION_KEY: backups have a key of their own.',
    );
  }
  return key;
}

type Query = (sql: string) => Promise<Record<string, unknown>[]>;
export const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Rows per table, as `<schema>.<table>`, in the database's own schemas. */
export async function rowCounts(query: Query): Promise<Record<string, number>> {
  const tables = (await query(
    `select schemaname as schema, tablename as name from pg_catalog.pg_tables
      where schemaname not in ('pg_catalog', 'information_schema') order by 1, 2`,
  )) as { schema: string; name: string }[];
  const counts: Record<string, number> = {};
  for (const { schema, name } of tables) {
    const [row] = await query(`select count(*) as n from ${quote(schema)}.${quote(name)}`);
    counts[`${schema}.${name}`] = Number(row?.n);
  }
  return counts;
}

/** What a run records besides its outcome. */
export interface Run {
  objectKey?: string;
  bytes?: number;
  counts?: Record<string, number>;
}

/** Do the work and write its row, worked or failed (and why); a failure is thrown on. */
export async function record(
  app: App,
  kind: (typeof BACKUP_RUN_KINDS)[number],
  work: (run: Run) => Promise<void>,
) {
  const run: Run = {};
  const write = (ok: boolean, reason: BackupFailure | null) =>
    app.orm.em.fork().insert(OpsBackup, {
      id: uuidv7(),
      kind,
      at: new Date(),
      ok,
      reason,
      objectKey: run.objectKey ?? null,
      bytes: run.bytes ?? null,
      counts: run.counts ?? null,
    });
  try {
    await work(run);
  } catch (error) {
    // With the database down there is no row to write: the error says what happened.
    await write(false, error instanceof BackupError ? error.reason : 'failed').catch(() => {});
    throw error;
  }
  await write(true, null);
  return run as Required<Run>;
}

/** An upload in a backup: its key and its size. */
export interface BackedUpFile {
  key: string;
  bytes: number;
}

/** What a backup found as it was made: the snapshot's time and counts, its files and volumes. */
interface Taken {
  at?: Date;
  counts?: Record<string, number>;
  files: BackedUpFile[];
  volumes: BackedUpFile[];
}

/** A stream, counting its bytes as they pass. */
export async function* counted(stream: AsyncIterable<Uint8Array>, add: (n: number) => void) {
  for await (const chunk of stream) {
    add(chunk.length);
    yield chunk;
  }
}

/** A part read as it streams, its size added to `list` once it is read. */
async function* sized(list: BackedUpFile[], key: string, body: AsyncIterable<Uint8Array>) {
  let bytes = 0;
  yield* part(
    key,
    counted(guarded('dump_failed', body), (n) => {
      bytes += n;
    }),
  );
  list.push({ key, bytes });
}

/**
 * A backup's parts as they are made. The counts, the dump and the list of uploads come from one
 * snapshot, held only while the dump runs: the uploads are listed when it is taken, then read
 * one at a time (one removed since is left out), each upload's size in the `files` part. Then
 * each container's volume, as its container has it then, each one's size in the `volumes` part.
 */
async function* backupParts(app: App, options: BackupOptions, taken: Taken) {
  const db = new pg.Client({ connectionString: app.env.DATABASE_URL });
  await db.connect();
  let listed: { key: string }[];
  try {
    await db.query('begin isolation level repeatable read read only');
    const { rows } = await db.query('select pg_export_snapshot() as id, now() as at');
    taken.at = new Date(rows[0].at);
    taken.counts = await rowCounts(async (sql) => (await db.query(sql)).rows);
    listed = await step('dump_failed', () => options.storage.list(UPLOADS_PREFIX));
    yield* part('manifest', [Buffer.from(JSON.stringify({ at: taken.at, counts: taken.counts }))]);
    const dump = options.tools.dump(app.env.DATABASE_URL, rows[0].id);
    yield* part('database', guarded('dump_failed', dump));
    await db.query('commit');
  } finally {
    await db.end();
  }
  for (const { key } of listed) {
    const file = await step('dump_failed', () => options.storage.get(key));
    if (file) yield* sized(taken.files, key, file);
  }
  yield* part('files', [Buffer.from(JSON.stringify(taken.files))]);
  for (const name of options.volumes?.names ?? []) {
    const tar = await step('dump_failed', async () => options.volumes?.read(name) ?? null);
    if (tar) yield* sized(taken.volumes, `${VOLUMES_PREFIX}${name}`, tar);
  }
  yield* part('volumes', [Buffer.from(JSON.stringify(taken.volumes))]);
}

/** `ape backup list`: the backups in the bucket, newest first: the object, its size, when stored. */
export async function listBackups(storage: Storage) {
  const objects = await storage.list(BACKUP_PREFIX);
  return objects
    .map(({ key, bytes, at }) => ({ objectKey: key, bytes, at }))
    .sort((a, b) => b.at.getTime() - a.at.getTime() || b.objectKey.localeCompare(a.objectKey));
}

/**
 * Remove the backups over 30 days old from the bucket, whether or not a row names them, then the
 * runs' rows over 30 days old.
 */
async function removeOld(app: App, storage: Storage): Promise<number> {
  const before = new Date(Date.now() - BACKUP_KEEP_DAYS * 86_400_000);
  const old = (await listBackups(storage)).filter((b) => b.at < before);
  for (const { objectKey } of old) await storage.remove(objectKey);
  await app.orm.em.fork().nativeDelete(OpsBackup, { at: { $lt: before } });
  return old.length;
}

/**
 * `ape backup`: the database, the uploads and the volumes, sealed with the snapshot's time and
 * counts and the files' and volumes' sizes, encrypted and streamed into
 * `backups/<time>-<random>.dump.enc`, recorded; then the backups over 30 days old are removed. A
 * failure is recorded with its code and thrown, and leaves no object behind.
 */
export async function runBackup(ctx: Pick<Ctx, 'app'>, options: BackupOptions) {
  const { app } = ctx;
  const taken: Taken = { files: [], volumes: [] };
  const run = await record(app, 'backup', async (run) => {
    const key = backupKey(options.key, app.env.APE_ENCRYPTION_KEY);
    const time = new Date().toISOString().replaceAll(':', '-');
    const objectKey = `${BACKUP_PREFIX}${time}-${randomBytes(4).toString('hex')}.dump.enc`;
    let bytes = 0;
    // A failure while making the parts keeps its own code; only the bucket's is `upload_failed`.
    const plain = guarded('failed', backupParts(app, options, taken));
    const sealed = counted(sealStream(key, plain), (n) => {
      bytes += n;
    });
    await step('upload_failed', () => options.storage.putStream(objectKey, sealed));
    Object.assign(run, { objectKey, bytes, counts: taken.counts });
  });
  const removed = await removeOld(app, options.storage);
  return {
    objectKey: run.objectKey,
    bytes: run.bytes,
    tables: Object.keys(run.counts).length,
    files: taken.files.length,
    volumes: taken.volumes.length,
    at: taken.at as Date,
    removed,
  };
}
