import { randomBytes } from 'node:crypto';
import { createOrm, type EntityManager, migrateUp } from '@buffcore/db';
import { createI18n } from '@buffcore/i18n';
import {
  type BackupOptions,
  rehearsalPrefix,
  restoreBackup,
  rowCounts,
  UPLOADS_PREFIX,
} from '@buffcore/modules/ops';
import type { App } from '@buffcore/server';
import type { Storage } from '@buffcore/storage';
import { en } from './backup-migrations.en.ts';

const messages = createI18n({
  catalogs: [
    {
      en,
      es: {
        'backupMigrations.flag':
          'ensayar las migraciones pendientes en la copia restaurada temporal',
        'backupMigrations.passed': 'Ensayo de migraciones aprobado ({ms} ms).',
        'backupMigrations.failed': 'Ensayo de migraciones fallido ({ms} ms).',
        'backupMigrations.count': '{table}: {count} filas',
        'backupMigrations.readOnly':
          'Un ensayo de migraciones no puede escribir en archivos ni volúmenes activos.',
        'backupMigrations.wrongDatabase':
          'La conexión de migraciones no llegó a la copia temporal.',
        'backupMigrations.left':
          'No se pudo eliminar la copia temporal {database}; el próximo ensayo volverá a intentarlo.',
      },
    },
  ],
});

const locale = () => new Intl.NumberFormat().resolvedOptions().locale;
export const migrationT = (key: string, values?: Record<string, unknown>) =>
  messages.t(locale(), key, values);

export interface BackupMigrationsResult {
  ok: boolean;
  ms: number;
  /** Counts after all pending migrations; null when any step, including cleanup, failed. */
  counts: Record<string, number> | null;
  /** Only when cleanup could not confirm that this copy was dropped. */
  leftover?: string;
}

class CopyLeft extends Error {
  readonly database: string;
  constructor(database: string) {
    super(migrationT('backupMigrations.left', { database }));
    this.database = database;
  }
}

const dropSql = (name: string) =>
  `drop database if exists "${name.replaceAll('"', '""')}" with (force)`;

/** Each sweep/drop opens its own admin connection and closes it before any restore or migration. */
async function onAdmin<T>(liveUrl: string, work: (em: EntityManager) => Promise<T>) {
  const url = new URL(liveUrl);
  url.pathname = '/postgres';
  const orm = await createOrm({ url: url.toString(), entities: [], poolMax: 1, debug: false });
  try {
    return await work(orm.em.fork());
  } finally {
    await orm.close(true);
  }
}

async function sweepCopies(liveUrl: string, prefix: string, live: string) {
  await onAdmin(liveUrl, async (em) => {
    const left = await em.execute<{ name: string }[]>(
      'select datname as name from pg_database where starts_with(datname::text, ?) and datname <> ?',
      [prefix, live],
    );
    for (const { name } of left) {
      if (!name.startsWith(prefix) || name === live) continue;
      try {
        await em.execute(dropSql(name));
      } catch {
        throw new CopyLeft(name);
      }
    }
  });
}

async function dropCopy(liveUrl: string, name: string) {
  let dropped = false;
  try {
    await onAdmin(liveUrl, async (em) => {
      await em.execute(dropSql(name));
      dropped = true;
    });
  } catch (error) {
    if (!dropped) throw new CopyLeft(name);
    throw error;
  }
}

const refuseWrite = async () => {
  throw new Error(migrationT('backupMigrations.readOnly'));
};

/** A checked restore reads every upload but sees it as present, so it never puts one back. */
function readOnlyStorage(storage: Storage): Storage {
  return {
    list: (prefix) => storage.list(prefix),
    get: (key) =>
      key.startsWith(UPLOADS_PREFIX) ? Promise.resolve(new Blob([]).stream()) : storage.get(key),
    put: refuseWrite,
    putStream: refuseWrite,
    remove: refuseWrite,
    removePrefix: refuseWrite,
  };
}

/** Reuse the checked restore without replacing uploads or touching a live container's volume. */
function rehearsalOptions(options: BackupOptions): BackupOptions {
  return {
    ...options,
    storage: readOnlyStorage(options.storage),
    ...(options.volumes
      ? {
          volumes: {
            ...options.volumes,
            async putBack(name: string, tar: AsyncIterable<Uint8Array>) {
              await options.volumes?.check(name, tar);
              return false;
            },
          },
        }
      : {}),
  };
}

/** Use the same migration runner as `ape migrate`, with no app, jobs or query logging on the copy. */
async function migrateCopy(url: string, app: App): Promise<Record<string, number>> {
  const orm = await createOrm({ url, entities: [], poolMax: 1, debug: false });
  try {
    const em = orm.em.fork();
    const [database] = await em.execute<{ name: string }[]>('select current_database() as name');
    if (database?.name !== decodeURIComponent(new URL(url).pathname.slice(1))) {
      throw new Error(migrationT('backupMigrations.wrongDatabase'));
    }
    await migrateUp(em, app.migrationSets());
    return await rowCounts((sql) => em.execute(sql));
  } finally {
    await orm.close(true);
  }
}

/** Restore the newest backup, migrate only the owned copy, and drop it even if a step fails. */
export async function rehearseMigrations(app: App, options: BackupOptions) {
  const liveUrl = app.env.DATABASE_URL;
  const live = decodeURIComponent(new URL(liveUrl).pathname.slice(1));
  const prefix = rehearsalPrefix(liveUrl);
  await sweepCopies(liveUrl, prefix, live);
  const into = `${prefix}${randomBytes(5).toString('hex')}`;
  let owned = false;
  try {
    const restoreOptions = rehearsalOptions(options);
    await restoreBackup(app.env, {
      ...restoreOptions,
      into,
      tools: {
        ...options.tools,
        async restore(url, dump) {
          // restoreBackup calls this only after it successfully creates its new database.
          owned = true;
          await options.tools.restore(url, dump);
        },
      },
    });
    const scratchUrl = new URL(app.env.DATABASE_URL);
    scratchUrl.pathname = `/${into}`;
    return await migrateCopy(scratchUrl.toString(), app);
  } finally {
    if (owned) await dropCopy(liveUrl, into);
  }
}

/** Allowlist the report: a driver or migration error can contain a row, SQL or credentials. */
export async function backupMigrations(
  work: () => Promise<Record<string, number>>,
  options: { json?: boolean } = {},
): Promise<void> {
  const started = Date.now();
  let counts: Record<string, number> | null = null;
  let leftover: string | undefined;
  try {
    counts = await work();
  } catch (error) {
    // Errors from restoring, migrating or cleanup may quote a row; none enter the report.
    if (error instanceof CopyLeft) leftover = error.database;
  }
  const result: BackupMigrationsResult = {
    ok: counts !== null,
    ms: Date.now() - started,
    counts,
    ...(leftover ? { leftover } : {}),
  };
  if (options.json) console.log(JSON.stringify(result));
  else for (const line of migrationLines(result)) console.log(line);
  if (!result.ok) process.exitCode = 1;
}

export function migrationLines(result: BackupMigrationsResult): string[] {
  const numbers = new Intl.NumberFormat(locale());
  const status = result.ok ? 'backupMigrations.passed' : 'backupMigrations.failed';
  return [
    migrationT(status, { ms: numbers.format(result.ms) }),
    ...(result.leftover
      ? [migrationT('backupMigrations.left', { database: result.leftover })]
      : []),
    ...Object.entries(result.counts ?? {}).map(([table, count]) =>
      migrationT('backupMigrations.count', { table, count: numbers.format(count) }),
    ),
  ];
}
