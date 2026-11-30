import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0003-machine-keys',
  up: `create table "machine_keys" ("id" uuid not null, "name" text not null, "prefix" text not null, "key_hash" text not null, "account_id" uuid not null, "part_type" text not null, "part_id" text not null, "created_at" timestamptz not null, "expires_at" timestamptz not null, "last_used_at" timestamptz null, "revoked_at" timestamptz null, primary key ("id"));
alter table "machine_keys" add constraint "machine_keys_key_hash_unique" unique ("key_hash");
create index "machine_keys_part_type_part_id_index" on "machine_keys" ("part_type", "part_id");`,
  down: `drop table if exists "machine_keys" cascade;`,
});
