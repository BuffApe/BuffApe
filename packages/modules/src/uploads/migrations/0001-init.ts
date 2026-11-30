import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "uploads" ("id" uuid not null, "account_id" uuid not null, "profile_id" uuid null, "kind" text not null, "status" text not null, "type" text not null, "created_at" timestamptz not null, "delete_after" timestamptz not null, primary key ("id"));
create index "uploads_account_id_index" on "uploads" ("account_id");
create index "uploads_profile_id_index" on "uploads" ("profile_id");
create index "uploads_delete_after_index" on "uploads" ("delete_after");
alter table "uploads" add constraint "uploads_status_check" check ("status" in ('waiting', 'processing', 'ready', 'failed'));`,
  down: `drop table if exists "uploads" cascade;`,
});
