import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "rt_sessions" ("id" uuid not null, "user_id" uuid not null, "profile_id" uuid null, "preview" boolean not null default false, "started_at" timestamptz not null, "ended_at" timestamptz null, "outcome" text null, primary key ("id"));
create table "session_log" ("id" uuid not null, "session_id" uuid not null, "seq" int not null, "sender" text not null, "at" timestamptz not null, "payload" jsonb not null, primary key ("id"));
alter table "session_log" add constraint "session_log_session_id_seq_unique" unique ("session_id", "seq");
alter table "session_log" add constraint "session_log_sender_check" check ("sender" in ('client', 'server'));`,
  down: `drop table if exists "rt_sessions" cascade;
drop table if exists "session_log" cascade;`,
});
