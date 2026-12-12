import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0003-media',
  up: `create table "publish_media" ("id" uuid not null, "upload_id" uuid not null, "alt" text not null default '', "decorative" boolean not null default false, "title" text null, "created_at" timestamptz not null, primary key ("id"));
alter table "publish_media" add constraint "publish_media_upload_id_unique" unique ("upload_id");`,
  down: `drop table if exists "publish_media" cascade;`,
});
