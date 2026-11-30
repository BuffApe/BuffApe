import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "devices" ("id" uuid not null, "account_id" uuid not null, "name" text not null, "profile_ids" text[] not null, "secret_hash" text not null, "created_by" uuid not null, "created_at" timestamptz not null, "last_seen_at" timestamptz null, primary key ("id"));
create index "devices_account_id_index" on "devices" ("account_id");
alter table "devices" add constraint "devices_secret_hash_unique" unique ("secret_hash");`,
  down: `drop table if exists "devices" cascade;`,
});
