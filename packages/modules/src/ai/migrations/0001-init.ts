import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "ai_calls" ("id" uuid not null, "at" timestamptz not null, "purpose" text not null, "profile_version" int not null, "runtime" text not null, "provider" text not null, "model" text not null, "status" text not null, "fallback_used" boolean not null, "locale" text not null, "input" jsonb null, "output" jsonb null, "tokens_in" int not null, "tokens_out" int not null, "cost_micro_usd" bigint not null, "latency_ms" int not null, "request_id" text null, "person_ref" text null, "refs" jsonb null, "error" text null, primary key ("id"));
create index "ai_calls_purpose_at_index" on "ai_calls" ("purpose", "at");
create table "ai_profiles" ("id" uuid not null, "purpose" text not null, "version_no" int not null, "state" text not null, "runtime" text not null, "provider" text not null, "model" text not null, "instructions" text not null, "limits" jsonb not null, "published_by" text null, "published_at" timestamptz null, "created_at" timestamptz not null, primary key ("id"));
alter table "ai_profiles" add constraint "ai_profiles_purpose_version_no_unique" unique ("purpose", "version_no");
alter table "ai_calls" add constraint "ai_calls_status_check" check ("status" in ('ok', 'error', 'timeout', 'check_failed', 'killed', 'capped', 'refused'));
alter table "ai_profiles" add constraint "ai_profiles_state_check" check ("state" in ('draft', 'published', 'previous'));`,
  down: `drop table if exists "ai_calls" cascade;
drop table if exists "ai_profiles" cascade;`,
});
