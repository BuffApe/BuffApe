import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0004-member-keys',
  up: `create table "member_keys" ("id" uuid not null, "name" text not null, "prefix" text not null, "key_hash" text not null, "user_id" uuid not null, "account_id" uuid not null, "created_at" timestamptz not null, "expires_at" timestamptz not null, "last_used_at" timestamptz null, "revoked_at" timestamptz null, primary key ("id"));
alter table "member_keys" add constraint "member_keys_key_hash_unique" unique ("key_hash");
create index "member_keys_account_id_index" on "member_keys" ("account_id");
create index "member_keys_user_id_account_id_index" on "member_keys" ("user_id", "account_id");`,
  down: `drop table if exists "member_keys" cascade;`,
});
