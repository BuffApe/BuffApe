import { defineMigration } from '@buffcore/db';

// The menus editors save (`update_navigation`): one row per menu and language, with its links and
// the revision a save names.
export default defineMigration({
  name: '0005-menus',
  up: `create table "publish_menus" ("id" uuid not null, "key" text not null, "locale" text not null, "navigation" jsonb not null, "revision" text not null, "updated_at" timestamptz not null, primary key ("id"));
alter table "publish_menus" add constraint "publish_menus_key_locale_unique" unique ("key", "locale");`,
  down: `drop table if exists "publish_menus" cascade;`,
});
