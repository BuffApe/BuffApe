import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0002-summaries',
  up: `create table "automation_summaries" ("week_from" text not null, "week_to" text not null, "numbers" jsonb not null, "pages" jsonb not null, "written_at" timestamptz not null, primary key ("week_from"));`,
  down: `drop table if exists "automation_summaries" cascade;`,
});
