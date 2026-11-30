import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "error_events" ("id" uuid not null, "group_id" uuid not null, "at" timestamptz not null, "release" text null, "source" text not null, "where" text null, "request_id" text null, "actor_id" text null, "message" text not null, "stack" text null, "tags" jsonb not null, primary key ("id"));
create index "error_events_group_id_at_index" on "error_events" ("group_id", "at");
create table "error_groups" ("id" uuid not null, "fingerprint" text not null, "title" text not null, "source" text not null, "where" text null, "status" text not null default 'open', "count" int not null default 0, "first_seen_at" timestamptz not null, "last_seen_at" timestamptz not null, "first_release" text null, "last_release" text null, primary key ("id"));
alter table "error_groups" add constraint "error_groups_fingerprint_unique" unique ("fingerprint");
create index "error_groups_last_seen_at_index" on "error_groups" ("last_seen_at");
alter table "error_events" add constraint "error_events_source_check" check ("source" in ('api', 'worker', 'process', 'admin', 'web', 'ios', 'android'));
alter table "error_groups" add constraint "error_groups_source_check" check ("source" in ('api', 'worker', 'process', 'admin', 'web', 'ios', 'android'));
alter table "error_groups" add constraint "error_groups_status_check" check ("status" in ('open', 'resolved', 'ignored'));`,
  down: `drop table if exists "error_events" cascade;
drop table if exists "error_groups" cascade;`,
});
