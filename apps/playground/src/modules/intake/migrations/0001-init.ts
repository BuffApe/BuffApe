import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "intake_answers" ("id" uuid not null, "account_id" uuid not null, "user_id" uuid not null, "frequency" text check ("frequency" in ('weekly', 'monthly', 'rarely')) not null, primary key ("id"));
create index "intake_answers_account_id_index" on "intake_answers" ("account_id");
alter table "intake_answers" add constraint "intake_answers_account_id_user_id_unique" unique ("account_id", "user_id");`,
  down: 'drop table if exists "intake_answers" cascade;',
});
