import type { CoreEnv } from '@buffcore/config';
import type { Ctx } from '@buffcore/server';
import type { Storage } from '@buffcore/storage';
import { BackupError, guarded, step } from './backup-error.ts';
import { openBackupParts, type Part } from './backup-format.ts';
import {
  type BackedUpFile,
  type BackupOptions,
  backupKey,
  counted,
  listBackups,
  type Run,
  record,
  UPLOADS_PREFIX,
  VOLUMES_PREFIX,
} from './backups.ts';
import { checkNewName, countsAt, databaseUrl, inScratch, intoNew, onServer } from './restore-db.ts';

/**
 * Restoring a backup (`backups.ts` makes them), read as it streams from the bucket. `ape backup
 * test` restores the newest into a scratch database it makes beside the live one, compares each
 * table's row count with the counts sealed in it, reads every upload it holds and compares each
 * one's size with the list sealed in it, unpacks each container's volume into a scratch volume and
 * compares its size the same way, and drops the scratch database and volumes. `ape backup restore`
 * restores the newest, or the one named, into a new database the Owner names, checks it the same
 * way, puts back the uploads the bucket no longer has and the volumes that are empty or missing,
 * and leaves the database for the Owner to switch to. The databases it makes, and the rules about
 * them, are `restore-db.ts`.
 *
 * A restore needs only the bucket, the key and a Postgres server: the live database may be gone.
 * `DATABASE_URL` names the server (and the live database's name, which is refused).
 */

/** What a restore reads from the environment. */
export type RestoreEnv = Pick<CoreEnv, 'DATABASE_URL' | 'APE_ENCRYPTION_KEY'>;

/** Fail as `counts_differ`, naming what differs or what only one side has. */
function same(what: string, sealed: Record<string, number>, found: Record<string, number>) {
  const differ = [...new Set([...Object.keys(sealed), ...Object.keys(found)])]
    .filter((t) => sealed[t] !== found[t])
    .sort();
  if (differ.length > 0) {
    throw new BackupError(
      'counts_differ',
      `The restored ${what} differ from the backup's in ${differ.join(', ')}.`,
    );
  }
}

const sizes = (files: BackedUpFile[]) => Object.fromEntries(files.map((f) => [f.key, f.bytes]));

/** A part's bytes, read whole: only the small ones (the manifest and the list of files). */
async function json<T>(body: AsyncIterable<Uint8Array>): Promise<T> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of body) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString()) as T;
}

/** Read a part to its end, answering its size. */
async function measure(body: AsyncIterable<Uint8Array>): Promise<number> {
  let bytes = 0;
  for await (const chunk of body) bytes += chunk.length;
  return bytes;
}

/** A backup being read: when it was taken, its counts, and the parts after them as they come. */
export interface Opened {
  objectKey: string;
  at: Date;
  counts: Record<string, number>;
  parts: AsyncGenerator<Part>;
}

const notWhole = (objectKey: string) =>
  new BackupError(
    'failed',
    `The backup ${objectKey} is not whole, or not in the order it is written.`,
  );

/**
 * The newest backup in the bucket (or the one named), opened as it streams: its first part (when
 * it was taken and its counts) is read, so a missing or wrong key fails before anything is made.
 */
async function openBackup(
  env: RestoreEnv,
  options: BackupOptions,
  run: Run,
  named?: string,
): Promise<Opened> {
  const key = backupKey(options.key, env.APE_ENCRYPTION_KEY);
  const objectKey =
    named ?? (await step('download_failed', () => listBackups(options.storage)))[0]?.objectKey;
  if (!objectKey)
    throw new BackupError('no_backup', 'There is no backup yet: run ape backup first.');
  run.objectKey = objectKey;
  const stream = await step('download_failed', () => options.storage.get(objectKey));
  if (!stream) {
    throw new BackupError(
      'missing_backup',
      `There is no backup ${objectKey} in the bucket: ape backup list lists them.`,
    );
  }
  const parts = openBackupParts(key, guarded('download_failed', stream));
  const first = await parts.next();
  if (first.done || first.value.name !== 'manifest') throw notWhole(objectKey);
  const manifest = await json<{ at: string; counts: Record<string, number> }>(first.value.body);
  return { objectKey, at: new Date(manifest.at), counts: manifest.counts, parts };
}

type Body = AsyncIterable<Uint8Array>;

/**
 * The parts after the manifest, in the order they are written: the database (handed to
 * `database`), each upload (handed to `file`, which answers its size), the list of files, which
 * the uploads read are checked against, then each volume (handed to `volume` by its process, its
 * size counted as it is read) and the list of volumes, checked the same way. A backup made before
 * volumes ends at the list of files. Anything else, or anything missing, fails.
 */
export async function readParts(
  backup: Opened,
  database: (body: Body) => Promise<void>,
  file: (key: string, body: Body) => Promise<number>,
  volume: (name: string, body: Body) => Promise<void>,
): Promise<{ files: BackedUpFile[]; volumes: BackedUpFile[] }> {
  let restored = false;
  let sealed: BackedUpFile[] | undefined;
  let sealedVolumes: BackedUpFile[] | undefined;
  const found: BackedUpFile[] = [];
  const foundVolumes: BackedUpFile[] = [];
  for await (const { name, body } of backup.parts) {
    if (!restored && name === 'database') {
      await database(body);
      restored = true;
    } else if (restored && !sealed && name.startsWith(UPLOADS_PREFIX)) {
      found.push({ key: name, bytes: await file(name, body) });
    } else if (restored && !sealed && name === 'files') {
      sealed = await json<BackedUpFile[]>(body);
    } else if (sealed && !sealedVolumes && name.startsWith(VOLUMES_PREFIX)) {
      let bytes = 0;
      const tar = counted(body, (n) => {
        bytes += n;
      });
      await volume(name.slice(VOLUMES_PREFIX.length), tar);
      foundVolumes.push({ key: name, bytes });
    } else if (sealed && !sealedVolumes && name === 'volumes') {
      sealedVolumes = await json<BackedUpFile[]>(body);
    } else throw notWhole(backup.objectKey);
  }
  if (!sealed || (foundVolumes.length && !sealedVolumes)) throw notWhole(backup.objectKey);
  same('files', sizes(sealed), sizes(found));
  same('volumes', sizes(sealedVolumes ?? []), sizes(foundVolumes));
  return { files: sealed, volumes: sealedVolumes ?? [] };
}

/**
 * Restore the database part into `url` and check its row counts against the sealed ones, before
 * any file is read. `counted` is told the counts found, whatever they are.
 */
const restoreInto =
  (
    backup: Opened,
    options: BackupOptions,
    url: string,
    counted = (_: Record<string, number>) => {},
  ) =>
  async (body: AsyncIterable<Uint8Array>) => {
    await step('restore_failed', () => options.tools.restore(url, body));
    const counts = await countsAt(url);
    counted(counts);
    same('row counts', backup.counts, counts);
  };

/** Unpack a volume with the product's tools, or, without them, only read it to its end. */
const volumeWith =
  (options: BackupOptions, work: 'check' | 'putBack', put = () => {}) =>
  async (name: string, tar: Body) => {
    const tools = options.volumes;
    if (!tools) return void (await measure(tar));
    const unpack = async () =>
      work === 'check' ? void (await tools.check(name, tar)) : tools.putBack(name, tar);
    if (await step('restore_failed', unpack)) put();
  };

const total = (list: BackedUpFile[]) => list.reduce((sum, f) => sum + f.bytes, 0);

/**
 * `ape backup test`: restore the newest backup into a scratch database, compare its row counts
 * with those sealed in it, read every upload it holds and compare their sizes with the list sealed
 * in it, unpack each volume into a scratch volume and compare its size, and drop the database. A
 * failure is recorded with its code and thrown.
 */
export async function testBackup(ctx: Pick<Ctx, 'app'>, options: BackupOptions) {
  const { app } = ctx;
  const liveUrl = app.env.DATABASE_URL;
  let read = { files: [] as BackedUpFile[], volumes: [] as BackedUpFile[] };
  const run = await record(app, 'restore_test', async (run) => {
    const backup = await openBackup(app.env, options, run);
    const counted = (counts: Record<string, number>) => {
      run.counts = counts;
    };
    read = await onServer(liveUrl, (server) =>
      inScratch(server, liveUrl, (url) =>
        readParts(
          backup,
          restoreInto(backup, options, url, counted),
          (_key, body) => measure(body),
          volumeWith(options, 'check'),
        ),
      ),
    );
  });
  return {
    objectKey: run.objectKey,
    tables: Object.keys(run.counts).length,
    files: read.files.length,
    fileBytes: total(read.files),
    volumes: read.volumes.length,
    volumeBytes: total(read.volumes),
  };
}

/**
 * Put back an upload the bucket no longer has, never over one it has; `put` is told of each one
 * put back. Answers its size.
 */
async function putBack(
  storage: Storage,
  key: string,
  body: AsyncIterable<Uint8Array>,
  put: () => void,
) {
  const there = await step('restore_failed', () => storage.get(key));
  if (there) {
    await there.cancel();
    return measure(body);
  }
  let bytes = 0;
  async function* counting() {
    for await (const chunk of body) {
      bytes += chunk.length;
      yield chunk;
    }
  }
  await step('restore_failed', () => storage.putStream(key, counting()));
  put();
  return bytes;
}

export interface RestoreOptions extends BackupOptions {
  /** The new database: a plain Postgres name that no database has yet. */
  into: string;
  /** The backup's object, as `ape backup list` shows it; the newest in the bucket when left out. */
  objectKey?: string;
}

/**
 * `ape backup restore`: the newest backup in the bucket (or the one named), decrypted into a new
 * database on the live one's server, whose row counts must match those sealed in the backup; then
 * the uploads the bucket no longer has are put back, and each volume that is empty or missing. The live database need not be there. The new
 * database is left for the Owner to switch to; one whose restore fails is dropped. A name is
 * refused before anything changes, a missing or wrong key before the database is made. What
 * happened is what the command says: it writes no row, since the database it would go in may be
 * gone, and the Owner is switching away from it.
 */
export async function restoreBackup(env: RestoreEnv, options: RestoreOptions) {
  const liveUrl = env.DATABASE_URL;
  return onServer(liveUrl, async (server) => {
    await checkNewName(server, liveUrl, options.into);
    const backup = await openBackup(env, options, {}, options.objectKey);
    const url = databaseUrl(liveUrl, options.into);
    let filesPutBack = 0;
    let volumesPutBack = 0;
    let read = { files: [] as BackedUpFile[], volumes: [] as BackedUpFile[] };
    await intoNew(server, options.into, async () => {
      read = await readParts(
        backup,
        restoreInto(backup, options, url),
        (key, body) =>
          putBack(options.storage, key, body, () => {
            filesPutBack++;
          }),
        volumeWith(options, 'putBack', () => {
          volumesPutBack++;
        }),
      );
    });
    return {
      objectKey: backup.objectKey,
      backupAt: backup.at,
      database: options.into,
      tables: Object.keys(backup.counts).length,
      files: read.files.length,
      filesPutBack,
      volumes: read.volumes.length,
      volumesPutBack,
    };
  });
}
