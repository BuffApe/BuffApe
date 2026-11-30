import { randomBytes } from 'node:crypto';
import {
  createOrm,
  diffMigrationSchema,
  type Migration,
  type MigrationSchema,
  migrateUp,
  replaySet,
} from '@buffcore/db';
import { databaseUnavailable, MigrationCreateError } from './migrate-create-messages.ts';

const connect = (url: string) =>
  createOrm({ url, entities: [], poolMax: 1, statementTimeoutMs: 10_000 });

async function openAdmin(url: string) {
  try {
    return await connect(url);
  } catch (error) {
    throw new MigrationCreateError(
      databaseUnavailable(error) ? 'migration.create.noDatabase' : 'migration.create.databaseSetup',
    );
  }
}

/** Worktree SQL runs as a fresh login that owns only the disposable database. */
async function createScratch(
  admin: Awaited<ReturnType<typeof connect>>,
  id: string,
  password: string,
) {
  try {
    await admin.em.fork().execute(`create role ${id} login noinherit password '${password}'`);
  } catch (error) {
    throw new MigrationCreateError(
      databaseUnavailable(error) ? 'migration.create.noDatabase' : 'migration.create.scratch',
    );
  }
  try {
    await admin.em.fork().execute(`create database ${id} owner ${id} template template0`);
  } catch {
    await admin.em.fork().execute(`drop role ${id}`);
    throw new MigrationCreateError('migration.create.scratch');
  }
}

function scratchUrl(adminUrl: string, id: string, password: string): string {
  const source = new URL(adminUrl);
  const url = new URL(`${source.protocol}//${source.host}/${id}`);
  url.username = id;
  url.password = password;
  for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'sslnegotiation']) {
    const value = source.searchParams.get(key);
    if (value !== null) url.searchParams.set(key, value);
  }
  return url.toString();
}

async function dropScratch(admin: Awaited<ReturnType<typeof connect>>, id: string) {
  const cleanup = admin.em.fork();
  try {
    try {
      await cleanup.execute(`drop database ${id} with (force)`);
    } finally {
      await cleanup.execute(`drop role ${id}`);
    }
  } catch {
    throw new MigrationCreateError('migration.create.failed');
  }
}

export async function generateTurnSql(
  adminUrl: string,
  module: string,
  migrations: readonly Migration[],
  target: MigrationSchema,
  signal?: AbortSignal,
) {
  const id = `ape_migration_${randomBytes(12).toString('hex')}`;
  const password = randomBytes(24).toString('hex');
  const url = scratchUrl(adminUrl, id, password);
  const admin = await openAdmin(adminUrl);
  try {
    signal?.throwIfAborted();
    await createScratch(admin, id, password);
    try {
      const orm = await connect(url);
      try {
        const em = orm.em.fork();
        const [identity] = await em.execute<{ database: string; login: string; role: string }[]>(
          'select current_database() as database, session_user as login, current_user as role',
        );
        if (identity?.database !== id || identity.login !== id || identity.role !== id)
          throw new MigrationCreateError('migration.create.scratch');
        // Only the single open session can replay SQL. It cannot start a second login.
        const provision = admin.em.fork();
        await provision.execute(`alter role ${id} nologin`);
        let stopped: Promise<unknown> | undefined;
        const terminate = () => {
          stopped = provision
            .execute('select pg_terminate_backend(pid) from pg_stat_activity where datname = ?', [
              id,
            ])
            .catch(() => undefined);
        };
        signal?.addEventListener('abort', terminate, { once: true });
        try {
          signal?.throwIfAborted();
          await migrateUp(em, [replaySet({ module, migrations })]);
          signal?.throwIfAborted();
          return await diffMigrationSchema(orm, target);
        } finally {
          signal?.removeEventListener('abort', terminate);
          await stopped;
        }
      } finally {
        await orm.close(true);
      }
    } finally {
      await dropScratch(admin, id);
    }
  } finally {
    await admin.close(true);
  }
}
