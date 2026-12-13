// Where usage rows live: one small interface any SQL store meets, its two tables, and forget
// (contract 4). SQL is written once with `?` placeholders; `numbered` turns them into Postgres's
// `$1, $2, …`. The package imports no driver: SQLite comes from `./sqlite.ts` (Node's built-in),
// Postgres from any client with `query(text, params)`.

export type Dialect = 'sqlite' | 'postgres';
export type Row = Record<string, unknown>;

/** A store: its dialect, and one call that runs a statement written for it. */
export interface Store {
  readonly dialect: Dialect;
  query(text: string, params?: readonly unknown[]): Promise<Row[]>;
}

/** A Postgres client's shape (`pg`'s `Client` or `Pool` has it). */
export interface PostgresClient {
  query(text: string, params?: unknown[]): Promise<{ rows: Row[] }>;
}

/** A statement and its values, written for one dialect. */
export interface Statement {
  text: string;
  params: unknown[];
}

export const EVENTS_TABLE = 'usage_events';
export const MERGES_TABLE = 'usage_merges';
/** IDs the person forgot: just the random ID and when, so a late batch under it is dropped. */
export const FORGOTTEN_TABLE = 'usage_forgotten';

/** The statement as the dialect writes it: `?` stays for SQLite, becomes `$n` for Postgres. */
export function numbered(text: string, dialect: Dialect): string {
  if (dialect === 'sqlite') return text;
  let n = 0;
  return text.replace(/\?/g, () => `$${++n}`);
}

/** Runs a statement written with `?` placeholders on the store. */
export const run = (store: Store, text: string, params: readonly unknown[] = []) =>
  store.query(numbered(text, store.dialect), params);

/** A store over a Postgres client. */
export function postgresStore(client: PostgresClient): Store {
  return {
    dialect: 'postgres',
    query: async (text, params = []) => (await client.query(text, [...params])).rows,
  };
}

/** The tables, by dialect: times as `timestamptz` or ISO text, properties as `jsonb` or JSON text. */
export function schema(dialect: Dialect): string[] {
  const [time, json] = dialect === 'postgres' ? ['timestamptz', 'jsonb'] : ['text', 'text'];
  return [
    `create table if not exists ${EVENTS_TABLE} (install text not null, session text not null,
      project text, version text not null, name text not null, at ${time} not null,
      props ${json} not null, received ${time} not null)`,
    `create index if not exists ${EVENTS_TABLE}_name_at on ${EVENTS_TABLE} (name, at)`,
    `create index if not exists ${EVENTS_TABLE}_install on ${EVENTS_TABLE} (install)`,
    `create table if not exists ${MERGES_TABLE} (from_id text primary key, to_id text not null,
      at ${time} not null)`,
    `create table if not exists ${FORGOTTEN_TABLE} (id text primary key, at ${time} not null)`,
  ];
}

/** Creates the tables when they are missing; running it again changes nothing. */
export async function setup(store: Store): Promise<void> {
  for (const statement of schema(store.dialect)) await run(store, statement);
}

/** Where an `install_merged` row's replaced ID sits, by dialect. */
const MERGED_FROM: Record<Dialect, string> = {
  sqlite: "json_extract(props, '$.from')",
  postgres: "props->>'from'",
};

/**
 * Contract 4: deletes one install ID wherever it is kept: its own events, every merge with it on
 * either side, and any install's `install_merged` event that names it as `from`. Another ID's
 * events stay, even one D was merged into: that is a different person's ID, not D's. The ID is
 * kept, alone, in `usage_forgotten`, so a batch already on its way under it is dropped (`collect`).
 */
export async function forget(store: Store, id: string, now = new Date()): Promise<void> {
  await run(
    store,
    `insert into ${FORGOTTEN_TABLE} (id, at) values (?, ?) on conflict (id) do nothing`,
    [id, now.toISOString()],
  );
  await run(store, `delete from ${EVENTS_TABLE} where install = ?`, [id]);
  await run(
    store,
    `delete from ${EVENTS_TABLE} where name = 'install_merged' and ${MERGED_FROM[store.dialect]} = ?`,
    [id],
  );
  await run(store, `delete from ${MERGES_TABLE} where from_id = ? or to_id = ?`, [id, id]);
}
