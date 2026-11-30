import type { EntityManager } from '@mikro-orm/postgresql';
import type { Migration, MigrationSet } from './migrations.ts';

export const migrationPackages: Migration = {
  name: '0002-migration-packages',
  up: `alter table buffcore_migrations add column if not exists package text;
alter table app_migrations add column if not exists package text;`,
  down: `alter table app_migrations drop column if exists package;
alter table buffcore_migrations drop column if exists package;`,
};

type Ledger = MigrationSet['scope'] | 'mata';
export const migrationTable = (scope: Ledger) => `${scope}_migrations`;

const LOCK = "hashtext('buffcore:extension-migrations')";
type Pool = Awaited<ReturnType<ReturnType<EntityManager['getConnection']>['getNativeClient']>>;
type Client = NonNullable<Parameters<Parameters<Pool['connect']>[0]>[1]>;

export class MigrationClash extends Error {
  readonly id: string;
  readonly first: string;
  readonly second: string;
  readonly renameSql?: string;

  constructor(
    id: string,
    first: string,
    second: string,
    recorded?: Pick<MigrationSet, 'module' | 'scope'>,
  ) {
    const clash = `Migration ${id} is claimed by both ${first} and ${second}.`;
    const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
    const update =
      recorded &&
      `update ${migrationTable(recorded.scope)} set package = ${quote(second)} where module = ${quote(recorded.module)} and package = ${quote(first)}`;
    super(
      update
        ? `${clash} If it is the same extension under a new name, record the new name: run \`${update}\` on the database; otherwise remove one of the two packages.`
        : clash,
    );
    this.id = id;
    this.first = first;
    this.second = second;
    if (update) this.renameSql = update;
  }
}

export class MigrationNumberClash extends Error {
  readonly id: string;

  constructor(id: string) {
    super(id);
    this.id = id;
  }
}

type MigrationNames = Pick<MigrationSet, 'module'> & {
  migrations: readonly Pick<Migration, 'name'>[];
};
const numberOf = (name: string) => /^0*(\d+)-/.exec(name)?.[1];

function numberClash(name: string, main: MigrationNames['migrations']) {
  const number = numberOf(name);
  if (!number || main.some((migration) => migration.name === name)) return;
  return main.find((migration) => numberOf(migration.name) === number)?.name;
}

/** Pending packages can clash even on a fresh database. For a branch, check its additions against main. */
export function checkDeclaredMigrations(
  sets: readonly MigrationNames[],
  main: readonly MigrationNames[],
): void;
export function checkDeclaredMigrations(sets: readonly MigrationSet[]): void;
export function checkDeclaredMigrations(
  sets: readonly (MigrationNames & Partial<Pick<MigrationSet, 'scope' | 'package'>>)[],
  main?: readonly MigrationNames[],
): void {
  const onMain = main && new Map(main.map((set) => [set.module, set.migrations]));
  const declared: Record<MigrationSet['scope'], Map<string, string>> = {
    buffcore: new Map(),
    app: new Map(),
  };
  for (const set of sets) {
    const priorMigrations = onMain?.get(set.module);
    const names = new Set<string>();
    for (const { name } of set.migrations) {
      const id = `${set.module}/${name}`;
      if (names.has(name)) throw new Error(`Migration ${id} is listed twice in the same set.`);
      names.add(name);
      const priorName = priorMigrations && numberClash(name, priorMigrations);
      if (priorName) throw new MigrationNumberClash(`${set.module}/${priorName}`);
      if (!set.package || !set.scope) continue;
      const prior = declared[set.scope].get(id);
      if (prior && prior !== set.package) {
        throw new MigrationClash(id, prior, set.package);
      }
      declared[set.scope].set(id, set.package);
    }
  }
}

interface RecordRow {
  module: string;
  name: string;
  package: string | null;
}

function recordQuery(scope: Ledger): string {
  // A check or a down can open a database that has yet to run the ledger migration.
  return `select module, name, to_jsonb(r)->>'package' as package from ${migrationTable(scope)} r`;
}

function records(rows: RecordRow[]) {
  return new Map(rows.map((r) => [`${r.module}/${r.name}`, r.package]));
}

export async function executed(em: EntityManager, scope: Ledger) {
  return records(await em.execute<RecordRow[]>(recordQuery(scope)));
}

/** A status read leaves fresh databases and databases with the old ledger as they are. */
export async function readMigrationRecords(em: EntityManager) {
  const [has] = await em.execute<Record<Ledger, boolean>[]>(`
    select to_regclass('buffcore_migrations') is not null as buffcore,
           to_regclass('mata_migrations') is not null as mata,
           to_regclass('app_migrations') is not null as app`);
  const core = has?.buffcore ? 'buffcore' : 'mata';
  return {
    buffcore: has?.[core] ? await executed(em, core) : records([]),
    app: has?.app ? await executed(em, 'app') : records([]),
  };
}

export async function lockInTransaction(em: EntityManager): Promise<void> {
  await em.execute(`select pg_advisory_xact_lock(${LOCK})`);
}

export type ExecuteMigrationSql = (sql: string, params?: readonly string[]) => Promise<unknown>;
type Commit = (work: (execute: ExecuteMigrationSql) => Promise<void>) => Promise<void>;
type Write<T> = (done: Map<string, string | null>, commit: Commit) => Promise<T>;

export async function writeMigrations<T>(em: EntityManager, set: MigrationSet, work: Write<T>) {
  if (set.package && !em.isInTransaction()) return withMigrationSession(em, set.scope, work);
  if (set.package) await lockInTransaction(em);
  return work(await executed(em, set.scope), (change) =>
    em.transactional((tx) => change((sql, params) => tx.execute(sql, params))),
  );
}

/** Hold the package check across separate commits on one connection, even with a one-client pool. */
async function withMigrationSession<T>(
  em: EntityManager,
  scope: MigrationSet['scope'],
  work: Write<T>,
): Promise<T> {
  const pool = await em.getConnection().getNativeClient();
  const client = await pool.connect();
  const platform = em.getPlatform();
  const execute: ExecuteMigrationSql = (sql, params) =>
    client.query(params ? platform.formatQuery(sql, params) : sql);
  let reusable = false;
  try {
    await client.query(`select pg_advisory_lock(${LOCK})`);
    try {
      const done = records((await client.query<RecordRow>(recordQuery(scope))).rows);
      return await work(done, (change) => commitMigration(client, () => change(execute)));
    } finally {
      await client.query(`select pg_advisory_unlock(${LOCK})`);
      reusable = true;
    }
  } finally {
    client.release(!reusable);
  }
}

async function commitMigration(client: Client, work: () => Promise<void>): Promise<void> {
  await client.query('begin');
  try {
    await work();
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

export function checkAppliedMigrations(
  set: MigrationSet,
  done: ReadonlyMap<string, string | null>,
): void {
  if (!set.package) return;
  for (const { name } of set.migrations) {
    const id = `${set.module}/${name}`;
    const owner = done.get(id);
    if (owner && owner !== set.package) throw new MigrationClash(id, owner, set.package, set);
  }
}
