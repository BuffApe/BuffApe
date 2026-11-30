import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0003-reports',
  up: `create table "problem_reports" ("id" uuid not null, "item_id" uuid not null, "category" text not null, "report_text" text not null, "ref" text null, "locale" text not null, "user_id" uuid null, "profile_id" uuid null, "account_id" uuid null, "created_at" timestamptz not null, primary key ("id"));
alter table "problem_reports" add constraint "problem_reports_item_id_unique" unique ("item_id");`,
  down: `drop table if exists "problem_reports" cascade;`,
});
