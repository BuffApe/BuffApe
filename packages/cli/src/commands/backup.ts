// `ape backup` and `ape backup test`: the database, the uploads and the containers' volumes,
// streamed through the product's own Postgres image (`pg-tools.ts`, so pg_dump matches the
// server's version; `services/volumes.ts`), encrypted under APE_BACKUP_KEY and stored in the
// bucket; and a restore of the newest into a scratch database that is checked and dropped. `ape backup list` and `ape backup restore`: the
// backups in the bucket, and one restored into a new database that is left for the Owner to switch
// to. These two need only the bucket, the key and a Postgres server: they never open the app, so
// they work with the live database gone. The work and its rules are `@buffcore/modules/ops`'s
// `backups.ts` and `restore.ts`; this file says what happened.
import { type CoreEnv, productionSetup } from '@buffcore/config';
import {
  BackupError,
  type BackupOptions,
  listBackups,
  rehearsalPrefix,
  restoreBackup,
  runBackup,
  testBackup,
} from '@buffcore/modules/ops';
import type { App } from '@buffcore/server';
import { createStorage, ensureBucket } from '@buffcore/storage';
import { findRoot, loadEnv, loadProduct, openApp } from '../project.ts';
import { backupMigrations, rehearseMigrations } from './backup-migrations.ts';
import { pgTools, postgresImage } from './pg-tools.ts';
import { volumeTools } from './services/volumes.ts';

/** The bucket in the environment; development makes it if it isn't there, as `migrate` does. */
async function bucket(env: CoreEnv) {
  if (!productionSetup(env.APE_ENV) && env.APE_S3_ENDPOINT) await ensureBucket(env);
  return createStorage(env);
}

/** The Postgres tools and the containers' volumes, both through the product's Postgres image. */
async function toolsFor(root: string) {
  let image: string | undefined;
  const volumes = volumeTools(await loadProduct(root), () => {
    image ??= postgresImage(root);
    return image;
  });
  return { tools: pgTools(root), volumes };
}

/** Open the product, run one backup command, close it. The key is read here and passed on only. */
async function withBackups<T>(work: (app: App, options: BackupOptions) => Promise<T>): Promise<T> {
  const root = findRoot();
  const app = await openApp(root);
  try {
    const options = {
      key: process.env.APE_BACKUP_KEY,
      storage: await bucket(app.env),
      ...(await toolsFor(root)),
    };
    return await work(app, options);
  } finally {
    await app.close();
  }
}

const size = (bytes: number) =>
  new Intl.NumberFormat('en', { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 }).format(
    bytes / 1_000_000,
  );
const files = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;
const volumes = (n: number) => `${n} ${n === 1 ? 'volume' : 'volumes'}`;

/** `ape backup`. */
export async function backup(): Promise<void> {
  await withBackups(async (app, options) => {
    const done = await runBackup({ app }, options);
    const held = done.volumes
      ? `, ${files(done.files)} and ${volumes(done.volumes)}`
      : ` and ${files(done.files)}`;
    console.log(
      `Backed up ${done.tables} tables${held}, encrypted, to ${done.objectKey} (${size(done.bytes)}).` +
        (done.removed ? ` Removed ${done.removed} over 30 days old.` : ''),
    );
  });
}

/** `ape backup test --json`'s answer (docs/AI_NATIVE.md): one line, always these keys. */
export interface BackupTestResult {
  ok: boolean;
  objectKey: string | null;
  tables: number | null;
  files: number | null;
  fileBytes: number | null;
  /** The containers' volumes it unpacked into scratch volumes, and their bytes. */
  volumes: number | null;
  volumeBytes: number | null;
  /** The failure's code, as Status shows it; null when it worked. */
  reason: BackupError['reason'] | null;
  /** What went wrong, in a sentence that never holds the key or a row; null when it worked. */
  error: string | null;
  ms: number;
}

/** What a restore test answers, worked or failed. */
export function testResult(
  outcome: Awaited<ReturnType<typeof testBackup>> | { error: unknown },
  ms: number,
): BackupTestResult {
  if ('error' in outcome) {
    const { error } = outcome;
    return {
      ok: false,
      objectKey: null,
      tables: null,
      files: null,
      fileBytes: null,
      volumes: null,
      volumeBytes: null,
      reason: error instanceof BackupError ? error.reason : 'failed',
      error: error instanceof Error ? error.message : String(error),
      ms,
    };
  }
  return { ok: true, ...outcome, reason: null, error: null, ms };
}

/** `ape backup test [--migrations] [--json]`. Exit 1 when the requested test fails. */
export async function backupTest(
  options: { json?: boolean; migrations?: boolean } = {},
): Promise<void> {
  if (options.migrations) {
    return backupMigrations(
      () => withBackups((app, backups) => rehearseMigrations(app, backups)),
      options,
    );
  }
  const started = Date.now();
  const outcome = await withBackups((app, backups) => testBackup({ app }, backups)).catch(
    (error: unknown) => ({ error }),
  );
  const result = testResult(outcome, Date.now() - started);
  if (options.json) {
    console.log(JSON.stringify(result));
    if (!result.ok) process.exitCode = 1;
    return;
  }
  if ('error' in outcome) throw outcome.error;
  const held = result.volumes
    ? `its ${files(result.files ?? 0)} (${size(result.fileBytes ?? 0)}) are whole, and its ${volumes(result.volumes)} (${size(result.volumeBytes ?? 0)}) unpack whole into scratch volumes`
    : `its ${files(result.files ?? 0)} (${size(result.fileBytes ?? 0)}) are whole`;
  console.log(
    `Restored ${result.objectKey} into a scratch database: the row counts of all ${result.tables} tables match, and ${held}. The scratch database${result.volumes ? ' and volumes are' : ' is'} dropped.`,
  );
}

const when = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });

type Listed = Awaited<ReturnType<typeof listBackups>>[number];

/** `ape backup list`'s lines: when stored, size and object, in columns, newest first. */
export function listLines(backups: Listed[]): string[] {
  if (backups.length === 0) return ['No backups in the bucket yet: run ape backup.'];
  const rows = backups.map((b) => [when.format(b.at), size(b.bytes), b.objectKey]);
  const widths = rows[0]?.map((_, i) => Math.max(...rows.map((r) => r[i]?.length ?? 0))) ?? [];
  return rows.map((r) =>
    r
      .map((cell, i) => cell.padEnd(widths[i] ?? 0))
      .join('  ')
      .trimEnd(),
  );
}

/** The environment and the bucket, without opening the app: the live database may be gone. */
async function fromBucket() {
  const root = findRoot();
  const env = loadEnv(root);
  return { root, env, storage: await bucket(env) };
}

/** `ape backup list`. */
export async function backupList(): Promise<void> {
  const { storage } = await fromBucket();
  for (const line of listLines(await listBackups(storage))) console.log(line);
}

/** Which of a backup's volumes a restore put back: those that were empty or missing. */
function volumeLine(all: number, back: number): string {
  if (back === all)
    return `Its ${volumes(all)} ${all === 1 ? 'was' : 'were'} empty or missing, and ${all === 1 ? 'is' : 'are'} back.`;
  if (back === 0)
    return `Its ${volumes(all)} held data, and ${all === 1 ? 'is' : 'are'} not changed.`;
  return `Of its ${volumes(all)}, ${back} that ${back === 1 ? 'was' : 'were'} empty or missing ${back === 1 ? 'is' : 'are'} back; the others held data and are not changed.`;
}

/**
 * What a restore says: what it restored, the files and volumes it put back, and how the Owner
 * switches to it.
 * The new address is the live one with only the database's name changed; its password is not shown.
 */
export function switchLines(
  liveUrl: string,
  done: {
    objectKey: string;
    backupAt: Date;
    database: string;
    tables: number;
    files: number;
    filesPutBack: number;
    volumes?: number;
    volumesPutBack?: number;
  },
): string[] {
  const url = new URL(liveUrl);
  const live = decodeURIComponent(url.pathname.slice(1));
  url.pathname = `/${done.database}`;
  if (url.password) url.password = '****';
  return [
    `Restored ${done.objectKey} into the new database ${done.database}: the row counts of all ${done.tables} tables match. What was written after the backup (${when.format(done.backupAt)}) is not in it.`,
    ...(done.files
      ? [
          `Of its ${files(done.files)}, ${done.filesPutBack} the bucket no longer had ${done.filesPutBack === 1 ? 'is' : 'are'} back; the others were there and are not changed.`,
        ]
      : []),
    ...(done.volumes ? [volumeLine(done.volumes, done.volumesPutBack ?? 0)] : []),
    'To switch to it:',
    `  1. Set DATABASE_URL to ${url} (the live one with only the database name changed) where the API, the worker and the product's processes read it (.env).`,
    '  2. Run ape migrate, in case the code is newer than the backup.',
    "  3. Restart the API, the worker and the product's processes (in development, ape stop, then ape dev).",
    `The old database, ${live}, is not changed (if it is still there): drop it once you no longer need it.`,
  ];
}

/** A person's `--into` can't take a rehearsal copy's name: the next rehearsal would drop it. */
export function refuseRehearsalName(liveUrl: string, into: string): void {
  const prefix = rehearsalPrefix(liveUrl);
  if (into.startsWith(prefix)) {
    throw new Error(
      `Names starting with ${prefix} are for ape backup test, which drops them: choose another.`,
    );
  }
}

/** `ape backup restore [--object <key>] --into <name>`. The key is read here and passed on only. */
export async function backupRestore(options: { into: string; object?: string }): Promise<void> {
  const { root, env, storage } = await fromBucket();
  refuseRehearsalName(env.DATABASE_URL, options.into);
  const done = await restoreBackup(env, {
    key: process.env.APE_BACKUP_KEY,
    storage,
    ...(await toolsFor(root)),
    into: options.into,
    ...(options.object ? { objectKey: options.object } : {}),
  });
  for (const line of switchLines(env.DATABASE_URL, done)) console.log(line);
}
