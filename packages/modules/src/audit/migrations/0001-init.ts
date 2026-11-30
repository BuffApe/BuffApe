import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "audit_log" ("id" uuid not null, "at" timestamptz not null, "actor_kind" text not null, "actor_id" varchar(255) not null, "via" varchar(255) null, "action" varchar(255) not null, "object_type" varchar(255) null, "object_id" varchar(255) null, "screen" varchar(255) null, "result" text not null, "detail" jsonb null, primary key ("id"));
create index "audit_log_at_index" on "audit_log" ("at");
create index "audit_log_actor_id_index" on "audit_log" ("actor_id");
create index "audit_log_object_id_index" on "audit_log" ("object_id");
alter table "audit_log" add constraint "audit_log_actor_kind_check" check ("actor_kind" in ('member', 'profile', 'operator', 'agent', 'client', 'system'));
alter table "audit_log" add constraint "audit_log_result_check" check ("result" in ('ok', 'denied', 'error'));`,
  down: `drop table if exists "audit_log" cascade;`,
});
