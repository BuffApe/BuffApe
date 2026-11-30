import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "notes" ("id" uuid not null, "account_id" uuid not null, "title" text not null, "body" text not null, "created_at" timestamptz not null, primary key ("id"));
create index "notes_account_id_index" on "notes" ("account_id");`,
  down: `drop table if exists "notes" cascade;`,
});
