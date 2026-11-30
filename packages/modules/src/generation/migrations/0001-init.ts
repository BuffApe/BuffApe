import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "generation_runs" ("id" uuid not null, "display_id" text not null, "kind" text not null, "purpose" text not null, "set_id" uuid not null, "input" jsonb not null, "status" text not null default 'queued', "estimate_micro_usd" bigint null, "cost_micro_usd" bigint null, "error" text null, "started_by" text not null, "started_at" timestamptz not null, "ended_at" timestamptz null, primary key ("id"));
alter table "generation_runs" add constraint "generation_runs_display_id_unique" unique ("display_id");
create index "generation_runs_set_id_index" on "generation_runs" ("set_id");
alter table "generation_runs" add constraint "generation_runs_status_check" check ("status" in ('queued', 'running', 'done', 'cancelled', 'failed'));`,
  down: `drop table if exists "generation_runs" cascade;`,
});
