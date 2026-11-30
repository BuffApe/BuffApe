import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { step } from './backup-error.ts';
import { quote, rowCounts } from './backups.ts';

/**
 * The databases a restore works with (`restore.ts`): the live one's server, a scratch database
 * for a restore test, and a new one for a restore. A restore never goes into a database it didn't
 * make, and never into the live one. With the live database gone, the server's own `postgres`
 * database is where new ones are made from.
 */

/** The database a URL names (the live one's, for `DATABASE_URL`). */
export const databaseName = (url: string) => decodeURIComponent(new URL(url).pathname.slice(1));

/** The address of another database on the live one's server, with the same credentials. */
export function databaseUrl(liveUrl: string, name: string): string {
  const url = new URL(liveUrl);
  url.pathname = `/${encodeURIComponent(name)}`;
  return url.toString();
}

/** The start of every restore test's scratch database name; a test drops any it finds. */
const scratchPrefix = (liveUrl: string) => `${databaseName(liveUrl).slice(0, 40)}_restore_`;

/** The start of every migration rehearsal's copy (`ape backup test --migrations`), which it drops. */
export const rehearsalPrefix = (liveUrl: string) =>
  `${databaseName(liveUrl).slice(0, 40)}_rehearsal_`;

/** Work in one database over a connection of its own, closed after. */
async function onDatabase<T>(url: string, work: (client: pg.Client) => Promise<T>) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/**
 * Work on the live database's server, connected to the live database, or to the server's own
 * `postgres` database when the live one is not there (it was lost, or this is a fresh server).
 */
export async function onServer<T>(liveUrl: string, work: (server: pg.Client) => Promise<T>) {
  const live = new pg.Client({ connectionString: liveUrl });
  try {
    await live.connect();
  } catch (error) {
    // 3D000: the database does not exist.
    if ((error as { code?: string }).code !== '3D000') throw error;
    return onDatabase(databaseUrl(liveUrl, 'postgres'), work);
  }
  try {
    return await work(live);
  } finally {
    await live.end();
  }
}

/** Each table's rows in the database at `url`. */
export const countsAt = (url: string) =>
  onDatabase(url, (client) => rowCounts(async (sql) => (await client.query(sql)).rows));

/**
 * A database made for one restore test, beside the live one, and dropped whatever happens. It is
 * named after the live one (`<live>_restore_<random>`), so a test that was stopped mid-restore
 * leaves no copy for long: the next test drops it first.
 */
export async function inScratch<T>(
  server: pg.Client,
  liveUrl: string,
  work: (url: string) => Promise<T>,
) {
  const drop = (name: string) =>
    server.query(`drop database if exists ${quote(name)} with (force)`);
  const left = await server.query<{ name: string }>(
    'select datname as name from pg_database where starts_with(datname::text, $1)',
    [scratchPrefix(liveUrl)],
  );
  for (const { name } of left.rows) await drop(name);
  const name = `${scratchPrefix(liveUrl)}${randomBytes(5).toString('hex')}`;
  await server.query(`create database ${quote(name)}`);
  try {
    return await work(databaseUrl(liveUrl, name));
  } finally {
    await drop(name);
  }
}

/** A name Postgres takes unquoted, which a `DATABASE_URL` carries as it is. */
const PLAIN_NAME = /^[a-z][a-z0-9_]{0,62}$/;

/**
 * Refuse a name before anything changes: one that isn't plain, the live database's (even when it
 * is gone), one a restore test would drop, or one a database on the server already has.
 */
export async function checkNewName(server: pg.Client, liveUrl: string, name: string) {
  if (!PLAIN_NAME.test(name)) {
    throw new Error(
      `"${name}" is not a plain database name: use lower-case letters, digits and underscores, starting with a letter, at most 63 characters.`,
    );
  }
  if (name === databaseName(liveUrl)) {
    throw new Error(
      `${name} is the live database: a restore goes into a new one, which you then switch to.`,
    );
  }
  if (name.startsWith(scratchPrefix(liveUrl))) {
    throw new Error(
      `Names starting with ${scratchPrefix(liveUrl)} are for ape backup test, which drops them: choose another.`,
    );
  }
  const taken = await server.query('select 1 from pg_database where datname = $1', [name]);
  if (taken.rows.length > 0) {
    throw new Error(
      `A database named ${name} already exists: a restore goes only into a new one. Choose another name.`,
    );
  }
}

/**
 * Make the database and do the work in it, dropping it if the work fails: only a database this run
 * made. A name taken since it was checked fails at `create database`, and nothing is dropped.
 */
export async function intoNew(server: pg.Client, name: string, work: () => Promise<void>) {
  await step('restore_failed', () => server.query(`create database ${quote(name)}`));
  try {
    await work();
  } catch (error) {
    await server.query(`drop database if exists ${quote(name)} with (force)`).catch(() => {});
    throw error;
  }
}
