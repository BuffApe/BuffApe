import { type EntityManager, MikroORM, type Options } from '@mikro-orm/postgresql';
import { trackPgClients } from './discardable-transaction.ts';

export type { EntityManager };

export interface OrmOptions {
  url: string;
  /** Entities of every module that is turned on, BuffCore's and the product's. */
  entities: NonNullable<Options['entities']>;
  debug?: boolean;
  /** At most this many connections (tests keep it small: many test apps share one Postgres). */
  poolMax?: number;
  /** Discover entities and build their desired schema without opening a connection. */
  connect?: boolean;
  /** Server statement deadline and matching client, acquisition and idle transaction limits. */
  statementTimeoutMs?: number;
}

/**
 * One MikroORM instance per process. Each request and each job works on its own fork
 * (`orm.em.fork()`); the global entity manager is never used directly.
 */
export function createOrm({
  url,
  entities,
  debug = false,
  poolMax,
  connect,
  statementTimeoutMs,
}: OrmOptions): Promise<MikroORM> {
  const schema = new URL(url).searchParams.get('schema');
  return MikroORM.init({
    clientUrl: url,
    ...(connect === false ? { connect } : {}),
    // MikroORM reads URL `schema`, but pg also needs it on every pooled connection.
    driverOptions: {
      onPoolCreated: trackPgClients,
      ...(schema ? { options: `-c search_path="${schema.replaceAll('"', '""')}",public` } : {}),
      ...(statementTimeoutMs === undefined
        ? {}
        : {
            statement_timeout: statementTimeoutMs,
            query_timeout: statementTimeoutMs + 1000,
            connectionTimeoutMillis: statementTimeoutMs + 1000,
            idle_in_transaction_session_timeout: statementTimeoutMs + 1000,
          }),
    },
    ...(poolMax ? { pool: { min: 0, max: poolMax } } : {}),
    entities,
    debug,
    forceUtcTimezone: true,
    ensureDatabase: false,
    discovery: { warnWhenNoEntities: false },
  });
}

/**
 * The SQL that brings the database in line with these entities: what a new migration holds.
 * Load only one module's entities: statements that don't touch its own tables are left out,
 * so a module's migration never creates, changes or drops another module's tables.
 */
export async function diffSql(orm: MikroORM): Promise<{ up: string; down: string }> {
  return ownSql(
    tableNames(orm),
    await orm.schema.getUpdateSchemaMigrationSQL({
      wrap: false,
      dropTables: true,
    }),
  );
}

export const tableNames = (orm: MikroORM): string[] =>
  [...orm.getMetadata().getAll().values()].map((meta) => meta.tableName);

export function ownSql(names: string[], { up, down }: { up: string; down: string }) {
  const tables = names.map((name) => `"${name}"`);
  const own = (sql: string) =>
    sql
      .split(/;\s*(?:\n|$)/)
      .map((s) => s.trim())
      .filter((s) => s && tables.some((t) => s.includes(t)))
      .map((s) => `${s};\n`)
      .join('');
  return { up: own(up), down: own(down) };
}
