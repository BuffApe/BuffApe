import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "inbox_items" ("id" uuid not null, "display_id" text not null, "kind" text not null, "subject" text not null, "priority" text not null default 'normal', "status" text not null default 'open', "assignee_id" uuid null, "ref" text not null, "detail" jsonb not null, "account_id" uuid null, "profile_id" uuid null, "created_at" timestamptz not null, "resolved_at" timestamptz null, "resolved_by" text null, "resolution" text null, primary key ("id"));
alter table "inbox_items" add constraint "inbox_items_display_id_unique" unique ("display_id");
create index "inbox_items_ref_index" on "inbox_items" ("ref");
alter table "inbox_items" add constraint "inbox_items_priority_check" check ("priority" in ('normal', 'high'));
alter table "inbox_items" add constraint "inbox_items_status_check" check ("status" in ('open', 'resolved'));`,
  down: `drop table if exists "inbox_items" cascade;`,
});
