import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "privacy_requests" ("id" uuid not null, "type" text not null, "account_id" uuid not null, "profile_id" uuid null, "status" text not null default 'waiting', "asked_by" text not null, "asked_by_kind" text not null, "asked_at" timestamptz not null, "hold_until" timestamptz null, "file_key" text null, "expires_at" timestamptz null, "ended_at" timestamptz null, primary key ("id"));
create index "privacy_requests_account_id_index" on "privacy_requests" ("account_id");
create index "privacy_requests_profile_id_index" on "privacy_requests" ("profile_id");
alter table "privacy_requests" add constraint "privacy_requests_type_check" check ("type" in ('export', 'deletion'));
alter table "privacy_requests" add constraint "privacy_requests_status_check" check ("status" in ('waiting', 'ready', 'done', 'cancelled', 'failed', 'expired'));
alter table "privacy_requests" add constraint "privacy_requests_asked_by_kind_check" check ("asked_by_kind" in ('member', 'profile', 'device', 'operator', 'agent', 'client', 'system'));`,
  down: `drop table if exists "privacy_requests" cascade;`,
});
