import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "publish_paths" ("id" uuid not null, "locale" text not null, "path" text not null, "item_id" uuid not null, primary key ("id"));
create index "publish_paths_item_id_index" on "publish_paths" ("item_id");
alter table "publish_paths" add constraint "publish_paths_locale_path_unique" unique ("locale", "path");
create table "publish_redirects" ("id" uuid not null, "locale" text not null, "from_path" text not null, "item_id" uuid not null, "created_at" timestamptz not null, primary key ("id"));
create index "publish_redirects_item_id_index" on "publish_redirects" ("item_id");
alter table "publish_redirects" add constraint "publish_redirects_locale_from_path_unique" unique ("locale", "from_path");
create table "publish_schedules" ("id" uuid not null, "item_id" uuid not null, "version_id" uuid not null, "publish_at" timestamptz not null, primary key ("id"));
alter table "publish_schedules" add constraint "publish_schedules_item_id_unique" unique ("item_id");`,
  down: `drop table if exists "publish_schedules" cascade;
drop table if exists "publish_redirects" cascade;
drop table if exists "publish_paths" cascade;`,
});
