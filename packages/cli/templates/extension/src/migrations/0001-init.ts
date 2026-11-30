import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "{{key}}_items" ("id" uuid not null, "account_id" uuid not null, "title" text not null, primary key ("id"));
create index "{{key}}_items_account_id_index" on "{{key}}_items" ("account_id");`,
  down: `drop table if exists "{{key}}_items" cascade;`,
});
