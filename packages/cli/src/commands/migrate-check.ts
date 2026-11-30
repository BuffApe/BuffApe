// `ape migrate check` and `ape migrate reads`: a deploy's migrations only add, so the release that
// runs now keeps working on the migrated database and going back to it is always safe
// (RELEASES_AND_UPGRADES.md). A pending migration is refused when it takes away what the running
// release reads (`migration-removals.ts` says what counts). What it reads is what its own
// `ape migrate reads` printed, the tables and columns its entities map (`ape deploy` asks the
// running image); without that, everything the database has counts as read.
import { readFileSync } from 'node:fs';
import { type MigrationSet, migrationStatus } from '@buffcore/db';
import type { App } from '@buffcore/server';
import type { Command } from 'commander';
import { openApp } from '../project.ts';
import {
  type ColumnType,
  describe,
  type Removal,
  removalsOf,
  widens,
} from './migration-removals.ts';

/**
 * `ape migrate check`'s exit code when it refuses a migration, so a deploy tells a refusal from a
 * check that couldn't run (1, as any command that fails).
 */
export const MIGRATE_REFUSED = 2;

/** What a release reads: each table its entities map, with their columns. */
export type Reads = Record<string, string[]>;

/** What this release's entities read. */
export function readsOf(app: Pick<App, 'orm'>): Reads {
  const reads: Reads = {};
  for (const meta of app.orm.getMetadata().getAll().values()) {
    if (meta.embeddable || meta.virtual || !meta.tableName) continue;
    const columns = meta.props
      .filter((p) => p.persist !== false && ['scalar', 'm:1', '1:1'].includes(p.kind))
      .filter((p) => p.kind !== '1:1' || p.owner)
      .flatMap((p) => p.fieldNames ?? []);
    reads[meta.tableName] = [...new Set([...(reads[meta.tableName] ?? []), ...columns])].sort();
  }
  return reads;
}

/** The reads in `ape migrate reads`'s output: its one line of JSON, among any others. */
export function parseReads(text: string): Reads | null {
  for (const line of text.split('\n').reverse()) {
    try {
      const value = JSON.parse(line) as { reads?: unknown };
      if (value && typeof value.reads === 'object' && value.reads) return value.reads as Reads;
    } catch {
      // a line that isn't the reads
    }
  }
  return null;
}

/** A pending migration and what it would take away that the running release reads. */
export interface Refusal {
  migration: string;
  removal: Removal;
}

/** Each pending migration's removals that reach what the running release reads. */
export function refusals(
  pending: readonly { id: string; up: string }[],
  reads: Reads,
  types: ReadonlyMap<string, ColumnType>,
): Refusal[] {
  const refused: Refusal[] = [];
  for (const migration of pending) {
    for (const removal of removalsOf(migration.up)) {
      const columns = reads[removal.table];
      if (!columns) continue;
      if ('column' in removal && removal.kind !== 'required-column') {
        if (!columns.includes(removal.column)) continue;
        if (
          removal.kind === 'type' &&
          widens(types.get(`${removal.table}.${removal.column}`), removal.type)
        )
          continue;
      }
      refused.push({ migration: migration.id, removal });
    }
  }
  return refused;
}

/** The migrations not applied yet, in the order `ape migrate` runs them. */
async function pendingOf(app: App): Promise<{ id: string; up: string }[]> {
  const sets: MigrationSet[] = app.migrationSets();
  const applied = new Set(
    (await migrationStatus(app.orm.em.fork(), sets)).filter((m) => m.applied).map((m) => m.id),
  );
  return sets.flatMap((set) =>
    set.migrations
      .map((m) => ({ id: `${set.module}/${m.name}`, up: m.up }))
      .filter((m) => !applied.has(m.id)),
  );
}

/** The database's tables and columns now, with each column's type. */
async function schemaOf(app: App): Promise<{ reads: Reads; types: Map<string, ColumnType> }> {
  const rows = await app.orm.em
    .fork()
    .execute<
      { table_name: string; column_name: string; data_type: string; length: number | null }[]
    >(
      `select table_name, column_name, data_type, character_maximum_length as length
     from information_schema.columns where table_schema = current_schema()`,
    );
  const reads: Reads = {};
  const types = new Map<string, ColumnType>();
  for (const row of rows) {
    reads[row.table_name] = [...(reads[row.table_name] ?? []), row.column_name];
    types.set(`${row.table_name}.${row.column_name}`, {
      dataType: row.data_type,
      length: row.length,
    });
  }
  return { reads, types };
}

/**
 * `ape migrate check [--reads <file>]`: refuse pending migrations a running release can't live
 * with (exit 2). Reads of `{}` say no release runs: nothing reads the schema, so nothing is refused.
 */
export async function migrateCheck(options: { reads?: string }): Promise<void> {
  const given = options.reads
    ? parseReads(readFileSync(options.reads === '-' ? 0 : options.reads, 'utf8'))
    : null;
  const app = await openApp();
  try {
    const pending = await pendingOf(app);
    const schema = await schemaOf(app);
    if (!given)
      console.log(
        'What the running release reads is not known: everything the database has counts.',
      );
    const refused = refusals(pending, given ?? schema.reads, schema.types);
    if (refused.length) {
      console.error(
        [
          'Refused: these migrations take away what the running release reads, so it would break, and so would going back to it:',
          ...refused.map((r) => `  ${r.migration} ${describe(r.removal)}`),
          'Ship the release that stops reading it first, and take it away in a later deploy (expand, then contract).',
        ].join('\n'),
      );
      process.exitCode = MIGRATE_REFUSED;
      return;
    }
    console.log(
      pending.length
        ? `${pending.length} pending migration(s): none takes away what the running release reads.`
        : 'No pending migrations.',
    );
  } finally {
    await app.close();
  }
}

/** `ape migrate reads`: one line of JSON, the tables and columns this release's entities read. */
export async function migrateReads(): Promise<void> {
  const app = await openApp();
  try {
    console.log(JSON.stringify({ reads: readsOf(app) }));
  } finally {
    await app.close();
  }
}

/** `ape migrate check` and `ape migrate reads`, under `ape migrate`. */
export function addMigrateCheckCommands(migrate: Command): void {
  migrate
    .command('check')
    .description('Refuse pending migrations that take away what the running release reads')
    .option(
      '--reads <file>',
      'what it reads, as its ape migrate reads printed it (- for the input)',
    )
    .action((options: { reads?: string }) => migrateCheck(options));
  migrate
    .command('reads')
    .description("Print the tables and columns this release's entities read, as one line of JSON")
    .action(() => migrateReads());
}
