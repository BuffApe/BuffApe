import { defineMigration } from '@buffcore/db';

// `down` leaves the pg_trgm extension in place: other tables use it.
export default defineMigration({
  name: '0001-init',
  up: `create extension if not exists pg_trgm;
create table "content_items" ("id" uuid not null, "kind" text not null, "key" text not null, "locale" text not null, "source_item_id" uuid null, "live_version_id" uuid null, "draft_version_id" uuid null, primary key ("id"));
create index "content_items_key_trgm_index" on "content_items" using gin ("key" gin_trgm_ops);
alter table "content_items" add constraint "content_items_kind_key_locale_unique" unique ("kind", "key", "locale");
create table "content_sets" ("id" uuid not null, "display_id" text not null, "kind" text not null, "title" text not null, "locale" text null, "state" text not null default 'drafting', "note" text null, "approved_by" text null, "approved_at" timestamptz null, "published_at" timestamptz null, "created_by" text not null, "created_at" timestamptz not null, primary key ("id"));
alter table "content_sets" add constraint "content_sets_display_id_unique" unique ("display_id");
create table "content_versions" ("id" uuid not null, "item_id" uuid not null, "version_no" int not null, "state" text not null default 'draft', "content" jsonb not null, "set_id" uuid null, "source_version_id" uuid null, "edited_by_hand" boolean not null default false, "created_by" text not null, "created_at" timestamptz not null, "published_at" timestamptz null, primary key ("id"));
create index "content_versions_set_id_index" on "content_versions" ("set_id");
alter table "content_versions" add constraint "content_versions_item_id_version_no_unique" unique ("item_id", "version_no");
alter table "content_sets" add constraint "content_sets_state_check" check ("state" in ('drafting', 'in_review', 'published', 'rolled_back'));
alter table "content_versions" add constraint "content_versions_state_check" check ("state" in ('draft', 'published', 'previous'));`,
  down: `drop table if exists "content_items" cascade;
drop table if exists "content_sets" cascade;
drop table if exists "content_versions" cascade;`,
});
