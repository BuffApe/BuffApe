import type { EntityManager } from '@mikro-orm/postgresql';
import {
  checkAppliedMigrations,
  checkDeclaredMigrations,
  type ExecuteMigrationSql,
  executed,
  lockInTransaction,
  readMigrationRecords,
  migrationTable as table,
  writeMigrations,
} from './migration-records.ts';

/** One migration: plain SQL, generated from entity changes and reviewed, with its way back. */
export interface Migration {
  name: string;
  up: string;
  down: string;
}

export function defineMigration(migration: Migration): Migration {
  return migration;
}

/** A module's migrations. BuffCore's are recorded in `buffcore_migrations`, the product's in `app_migrations`. */
export interface MigrationSet {
  module: string;
  scope: 'buffcore' | 'app';
  /** The installed extension's package name, recorded after the kernel's ledger migration. */
  package?: string;
  migrations: readonly Migration[];
}

/**
 * Databases made before the rename (2026-10-15) recorded BuffCore's migrations in `mata_migrations`:
 * the table is renamed once, keeping its rows, so their migrations aren't run again.
 */
const RENAME_OLD_TABLE = `do $$ begin
  if to_regclass('mata_migrations') is not null and to_regclass('buffcore_migrations') is null then
    alter table mata_migrations rename to buffcore_migrations;
  end if;
end $$`;

async function ensureTables(em: EntityManager): Promise<void> {
  await em.execute(RENAME_OLD_TABLE);
  for (const scope of ['buffcore', 'app'] as const) {
    await em.execute(
      `create table if not exists ${table(scope)} (module text not null, name text not null, executed_at timestamptz not null default clock_timestamp(), primary key (module, name))`,
    );
  }
}

/** Run each SQL statement in order (MikroORM's generated SQL is one statement per line). */
async function run(execute: ExecuteMigrationSql, sql: string): Promise<void> {
  for (const statement of sql
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean)) {
    await execute(statement);
  }
}

/** Apply pending migrations in set order (BuffCore's first), each in its own transaction. */
export async function migrateUp(
  em: EntityManager,
  sets: readonly MigrationSet[],
): Promise<string[]> {
  checkDeclaredMigrations(sets);
  await ensureTables(em);
  const applied: string[] = [];
  for (const set of sets) {
    const owner = set.package;
    const installed = await writeMigrations(em, set, (done, commit) =>
      applyPending(set, done, (migration) =>
        commit(async (execute) => {
          await run(execute, migration.up);
          const fields = owner
            ? '(module, name, package) values (?, ?, ?)'
            : '(module, name) values (?, ?)';
          const values = [set.module, migration.name];
          if (owner) values.push(owner);
          await execute(`insert into ${table(set.scope)} ${fields}`, values);
        }),
      ),
    );
    applied.push(...installed);
  }
  return applied;
}

async function applyPending(
  set: MigrationSet,
  done: Map<string, string | null>,
  apply: (migration: Migration) => Promise<void>,
): Promise<string[]> {
  checkAppliedMigrations(set, done);
  const applied: string[] = [];
  for (const migration of set.migrations) {
    const id = `${set.module}/${migration.name}`;
    if (done.has(id)) continue;
    await apply(migration);
    done.set(id, set.package ?? null);
    applied.push(id);
  }
  return applied;
}

/** Revert the most recently applied migration, whichever module it belongs to. */
export async function migrateDown(
  em: EntityManager,
  sets: readonly MigrationSet[],
): Promise<string | undefined> {
  await ensureTables(em);
  checkDeclaredMigrations(sets);
  return em.transactional(async (tx) => {
    await lockInTransaction(tx);
    const [last] = await tx.execute<{ scope: 'buffcore' | 'app'; module: string; name: string }[]>(
      `select 'buffcore' as scope, module, name, executed_at from buffcore_migrations
       union all select 'app', module, name, executed_at from app_migrations
       order by executed_at desc limit 1`,
    );
    if (!last) return undefined;
    const set = sets.find((s) => s.module === last.module && s.scope === last.scope);
    const migration = set?.migrations.find((m) => m.name === last.name);
    if (!set || !migration)
      throw new Error(`Migration ${last.module}/${last.name} is applied but its file is missing`);
    if (set.package) checkAppliedMigrations(set, await executed(tx, set.scope));
    await run((statement) => tx.execute(statement), migration.down);
    await tx.execute(`delete from ${table(last.scope)} where module = ? and name = ?`, [
      last.module,
      last.name,
    ]);
    return `${last.module}/${last.name}`;
  });
}

/**
 * Revert every applied migration of one module, newest first, so its tables go: how an extension's
 * data is deleted (EXTENSIONS.md, "Remove"), never a rollback.
 */
export async function revertModule(em: EntityManager, set: MigrationSet): Promise<string[]> {
  await ensureTables(em);
  return writeMigrations(em, set, (done, commit) =>
    revertApplied(set, done, (migration) =>
      commit(async (execute) => {
        await run(execute, migration.down);
        await execute(`delete from ${table(set.scope)} where module = ? and name = ?`, [
          set.module,
          migration.name,
        ]);
      }),
    ),
  );
}

async function revertApplied(
  set: MigrationSet,
  done: Map<string, string | null>,
  revert: (migration: Migration) => Promise<void>,
): Promise<string[]> {
  checkAppliedMigrations(set, done);
  const reverted: string[] = [];
  for (const migration of [...set.migrations].reverse()) {
    const id = `${set.module}/${migration.name}`;
    if (!done.has(id)) continue;
    await revert(migration);
    done.delete(id);
    reverted.push(id);
  }
  return reverted;
}

export async function migrationStatus(
  em: EntityManager,
  sets: readonly MigrationSet[],
): Promise<{ id: string; applied: boolean }[]> {
  checkDeclaredMigrations(sets);
  await ensureTables(em);
  return statusOf(sets, {
    buffcore: await executed(em, 'buffcore'),
    app: await executed(em, 'app'),
  });
}

function statusOf(
  sets: readonly MigrationSet[],
  done: Awaited<ReturnType<typeof readMigrationRecords>>,
) {
  return sets.flatMap((set) => {
    checkAppliedMigrations(set, done[set.scope]);
    return set.migrations.map(({ name }) => {
      const id = `${set.module}/${name}`;
      return { id, applied: done[set.scope].has(id) };
    });
  });
}

/** Report applied migrations missing from this code without creating or changing either ledger. */
export async function migrationReport(em: EntityManager, sets: readonly MigrationSet[]) {
  checkDeclaredMigrations(sets);
  const done = await readMigrationRecords(em);
  const rows = statusOf(sets, done);
  for (const { scope, module, migrations } of sets)
    for (const { name } of migrations) done[scope].delete(`${module}/${name}`);
  return { rows, missing: [...[...done.buffcore.keys()].sort(), ...[...done.app.keys()].sort()] };
}
