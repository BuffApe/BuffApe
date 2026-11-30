import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "api_keys" ("id" uuid not null, "kind" text not null, "name" text not null, "prefix" text not null, "key_hash" text not null, "operator_id" uuid not null, "roles" text[] not null, "created_at" timestamptz not null, "expires_at" timestamptz not null, "last_used_at" timestamptz null, "revoked_at" timestamptz null, primary key ("id"));
alter table "api_keys" add constraint "api_keys_key_hash_unique" unique ("key_hash");
alter table "api_keys" add constraint "api_keys_kind_check" check ("kind" in ('api', 'gateway'));`,
  down: `drop table if exists "api_keys" cascade;`,
});
