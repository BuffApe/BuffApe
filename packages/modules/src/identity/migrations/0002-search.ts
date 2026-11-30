import { defineMigration } from '@buffcore/db';

/**
 * Trigram indexes for the People search (`matchText` in @buffcore/db). `email` is citext, so its
 * index is on the text form, which is what `matchText` queries.
 */
export default defineMigration({
  name: '0002-search',
  up: `create extension if not exists pg_trgm;
create index "users_name_trgm_index" on "users" using gin ("name" gin_trgm_ops);
create index "users_email_trgm_index" on "users" using gin (("email"::text) gin_trgm_ops);
create index "accounts_display_id_trgm_index" on "accounts" using gin ("display_id" gin_trgm_ops);`,
  down: `drop index if exists "accounts_display_id_trgm_index";
drop index if exists "users_email_trgm_index";
drop index if exists "users_name_trgm_index";`,
});
