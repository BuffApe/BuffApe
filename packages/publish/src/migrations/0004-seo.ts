import { defineMigration } from '@buffcore/db';

// A person's redirects beside the ones moves leave: a row points at a record (`item_id`) or at a
// path on the site (`to_path`). And the site's settings, starting with the default share image.
// `down` drops the people's redirects, which point at no record, before the column comes back.
export default defineMigration({
  name: '0004-seo',
  up: `alter table "publish_redirects" alter column "item_id" drop not null;
alter table "publish_redirects" add "to_path" text null;
create table "publish_settings" ("id" uuid not null, "key" text not null, "value" text not null, primary key ("id"));
alter table "publish_settings" add constraint "publish_settings_key_unique" unique ("key");`,
  down: `drop table if exists "publish_settings" cascade;
delete from "publish_redirects" where "item_id" is null;
alter table "publish_redirects" drop column "to_path";
alter table "publish_redirects" alter column "item_id" set not null;`,
});
