import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "automation_dials" ("action" text not null, "dial" text not null, "changed_at" timestamptz not null, "changed_by" text not null, primary key ("action"));
alter table "automation_dials" add constraint "automation_dials_dial_check" check ("dial" in ('off', 'draft', 'ask_first'));`,
  down: `drop table if exists "automation_dials" cascade;`,
});
