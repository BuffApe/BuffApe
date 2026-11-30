import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create extension if not exists citext;
create table "accounts" ("id" uuid not null, "display_id" text not null, "kind" text not null, "time_zone" text null, "default_locale" text null, "signup_source" text null, "signup_ref_code" text null, "deleted_at" timestamptz null, "created_at" timestamptz not null, primary key ("id"));
alter table "accounts" add constraint "accounts_display_id_unique" unique ("display_id");
create table "account_members" ("id" uuid not null, "account_id" uuid not null, "user_id" uuid not null, "role" text not null, "is_primary" boolean not null default false, "created_at" timestamptz not null, primary key ("id"));
create index "account_members_account_id_index" on "account_members" ("account_id");
create index "account_members_user_id_index" on "account_members" ("user_id");
alter table "account_members" add constraint "account_members_account_id_user_id_unique" unique ("account_id", "user_id");
create table "auth_accounts" ("id" uuid not null, "account_id" text not null, "provider_id" text not null, "user_id" uuid not null, "access_token" text null, "refresh_token" text null, "id_token" text null, "access_token_expires_at" timestamptz null, "refresh_token_expires_at" timestamptz null, "scope" text null, "password" text null, "created_at" timestamptz not null, "updated_at" timestamptz not null, primary key ("id"));
create index "auth_accounts_user_id_index" on "auth_accounts" ("user_id");
create table "auth_sessions" ("id" uuid not null, "expires_at" timestamptz not null, "token" text not null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "ip_address" text null, "user_agent" text null, "user_id" uuid not null, primary key ("id"));
alter table "auth_sessions" add constraint "auth_sessions_token_unique" unique ("token");
create index "auth_sessions_user_id_index" on "auth_sessions" ("user_id");
create table "auth_two_factors" ("id" uuid not null, "secret" text not null, "backup_codes" text not null, "user_id" uuid not null, "verified" boolean null, "failed_verification_count" int null, "locked_until" timestamptz null, primary key ("id"));
create index "auth_two_factors_secret_index" on "auth_two_factors" ("secret");
create index "auth_two_factors_user_id_index" on "auth_two_factors" ("user_id");
create table "auth_verifications" ("id" uuid not null, "identifier" text not null, "value" text not null, "expires_at" timestamptz not null, "created_at" timestamptz not null, "updated_at" timestamptz not null, primary key ("id"));
create index "auth_verifications_identifier_index" on "auth_verifications" ("identifier");
create table "invite_codes" ("id" uuid not null, "code_hash" text not null, "created_by" uuid not null, "uses_left" int not null, "expires_at" timestamptz null, "created_at" timestamptz not null, primary key ("id"));
alter table "invite_codes" add constraint "invite_codes_code_hash_unique" unique ("code_hash");
create table "operators" ("user_id" uuid not null, "roles" text[] not null, "status" text not null default 'active', "last_active_at" timestamptz null, "created_at" timestamptz not null, primary key ("user_id"));
create table "users" ("id" uuid not null, "name" text not null, "email" citext not null, "email_verified" boolean not null, "image" text null, "two_factor_enabled" boolean null, "locale" text null, "created_at" timestamptz not null, "updated_at" timestamptz not null, primary key ("id"));
alter table "users" add constraint "users_email_unique" unique ("email");
alter table "operators" add constraint "operators_status_check" check ("status" in ('active', 'disabled'));`,
  down: `drop table if exists "accounts" cascade;
drop table if exists "account_members" cascade;
drop table if exists "auth_accounts" cascade;
drop table if exists "auth_sessions" cascade;
drop table if exists "auth_two_factors" cascade;
drop table if exists "auth_verifications" cascade;
drop table if exists "invite_codes" cascade;
drop table if exists "operators" cascade;
drop table if exists "users" cascade;`,
});
