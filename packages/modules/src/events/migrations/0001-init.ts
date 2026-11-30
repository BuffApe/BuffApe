import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "events" ("id" uuid not null, "name" text not null, "at" timestamptz not null, "received_at" timestamptz not null, "actor_kind" text not null, "actor_id" text not null, "account_id" uuid null, "profile_id" uuid null, "session_id" uuid null, "device_id" uuid null, "surface" text not null, "app_version" text not null, "platform" text not null, "locale" text not null, "props" jsonb not null, primary key ("id"));
create index "events_name_at_index" on "events" ("name", "at");`,
  down: `drop table if exists "events" cascade;`,
});
