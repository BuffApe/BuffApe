// A store on SQLite through Node's built-in `node:sqlite`. Its own entry
// (`@buffcore/analytics/sqlite`), so loading the package's main entry never loads SQLite.
import { DatabaseSync } from 'node:sqlite';
import type { Store } from './store.ts';

/** A store over a SQLite file, or one in memory; `db` is the open database, to close. */
export function sqliteStore(file = ':memory:'): Store & { db: DatabaseSync } {
  const db = new DatabaseSync(file);
  return {
    dialect: 'sqlite',
    db,
    query: async (text, params = []) =>
      db.prepare(text).all(...(params as (string | number | null)[])) as Record<string, unknown>[],
  };
}
