import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "tasks" ("id" uuid not null, "account_id" uuid not null, "title" text not null, "created_at" timestamptz not null, primary key ("id"));
create index "tasks_account_id_index" on "tasks" ("account_id");`,
  down: `drop table if exists "tasks" cascade;`,
});
