import { defineMigration } from '@buffcore/db';

// `down` leaves the pg_trgm extension in place: other tables may use it.
export default defineMigration({
  name: '0001-init',
  up: `create extension if not exists pg_trgm;
create table "profiles" ("id" uuid not null, "display_id" text not null, "account_id" uuid null, "display_name" text not null, "locale" text not null, "settings" jsonb not null, "is_test" boolean not null default false, "deleted_at" timestamptz null, "created_at" timestamptz not null, "updated_at" timestamptz not null, primary key ("id"));
alter table "profiles" add constraint "profiles_display_id_unique" unique ("display_id");
create index "profiles_account_id_index" on "profiles" ("account_id");
create index "profiles_display_name_trgm_index" on "profiles" using gin ("display_name" gin_trgm_ops);
create index "profiles_display_id_trgm_index" on "profiles" using gin ("display_id" gin_trgm_ops);`,
  down: `drop table if exists "profiles" cascade;`,
});
