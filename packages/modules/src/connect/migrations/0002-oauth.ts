import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0002-oauth',
  up: `create table "oauth_access_tokens" ("id" uuid not null, "client_id" text not null, "session_id" uuid null, "reference_id" text null, "authorization_code_id" text null, "resources" jsonb null, "requested_user_info_claims" jsonb null, "expires_at" timestamptz not null, "created_at" timestamptz not null, "revoked" timestamptz null, "confirmation" jsonb null, "scopes" jsonb not null, "token" text not null, "user_id" uuid null, "refresh_id" uuid null, primary key ("id"));
create index "oauth_access_tokens_client_id_index" on "oauth_access_tokens" ("client_id");
create index "oauth_access_tokens_session_id_index" on "oauth_access_tokens" ("session_id");
create index "oauth_access_tokens_authorization_code_id_index" on "oauth_access_tokens" ("authorization_code_id");
alter table "oauth_access_tokens" add constraint "oauth_access_tokens_token_unique" unique ("token");
create index "oauth_access_tokens_user_id_index" on "oauth_access_tokens" ("user_id");
create index "oauth_access_tokens_refresh_id_index" on "oauth_access_tokens" ("refresh_id");
create table "oauth_clients" ("id" uuid not null, "client_id" text not null, "client_secret" text null, "client_discovery_id" text null, "disabled" boolean null, "skip_consent" boolean null, "enable_end_session" boolean null, "subject_type" text null, "scopes" jsonb null, "client_credentials_scopes" jsonb null, "user_id" uuid null, "created_at" timestamptz null, "updated_at" timestamptz null, "name" text null, "uri" text null, "icon" text null, "contacts" jsonb null, "tos" text null, "policy" text null, "software_id" text null, "software_version" text null, "software_statement" text null, "redirect_uris" jsonb not null, "post_logout_redirect_uris" jsonb null, "backchannel_logout_uri" text null, "backchannel_logout_session_required" boolean null, "token_endpoint_auth_method" text null, "application_type" text null, "jwks" text null, "jwks_uri" text null, "grant_types" jsonb null, "response_types" jsonb null, "require_pkce" boolean null, "dpop_bound_access_tokens" boolean null, "reference_id" text null, "metadata" jsonb null, primary key ("id"));
alter table "oauth_clients" add constraint "oauth_clients_client_id_unique" unique ("client_id");
create index "oauth_clients_user_id_index" on "oauth_clients" ("user_id");
create table "oauth_client_assertions" ("id" text not null, "expires_at" timestamptz not null, primary key ("id"));
create table "oauth_client_resources" ("id" uuid not null, "client_id" text not null, "resource_id" text not null, "metadata" jsonb null, "created_at" timestamptz null, primary key ("id"));
create index "oauth_client_resources_client_id_index" on "oauth_client_resources" ("client_id");
create index "oauth_client_resources_resource_id_index" on "oauth_client_resources" ("resource_id");
alter table "oauth_client_resources" add constraint "oauth_client_resources_client_id_resource_id_uidx" unique ("client_id", "resource_id");
create table "oauth_consents" ("id" uuid not null, "client_id" text not null, "user_id" uuid null, "reference_id" text null, "resources" jsonb null, "requested_user_info_claims" jsonb null, "scopes" jsonb not null, "created_at" timestamptz not null, "updated_at" timestamptz not null, primary key ("id"));
create index "oauth_consents_client_id_index" on "oauth_consents" ("client_id");
create index "oauth_consents_user_id_index" on "oauth_consents" ("user_id");
create table "oauth_refresh_tokens" ("id" uuid not null, "client_id" text not null, "session_id" uuid null, "reference_id" text null, "authorization_code_id" text null, "resources" jsonb null, "requested_user_info_claims" jsonb null, "expires_at" timestamptz not null, "created_at" timestamptz not null, "revoked" timestamptz null, "confirmation" jsonb null, "scopes" jsonb not null, "token" text not null, "user_id" uuid not null, "rotated_at" timestamptz null, "rotation_replay_response" text null, "rotation_replay_expires_at" timestamptz null, "auth_time" timestamptz null, primary key ("id"));
create index "oauth_refresh_tokens_client_id_index" on "oauth_refresh_tokens" ("client_id");
create index "oauth_refresh_tokens_session_id_index" on "oauth_refresh_tokens" ("session_id");
create index "oauth_refresh_tokens_authorization_code_id_index" on "oauth_refresh_tokens" ("authorization_code_id");
alter table "oauth_refresh_tokens" add constraint "oauth_refresh_tokens_token_unique" unique ("token");
create index "oauth_refresh_tokens_user_id_index" on "oauth_refresh_tokens" ("user_id");
create table "oauth_resources" ("id" uuid not null, "identifier" text not null, "name" text not null, "access_token_ttl" int null, "refresh_token_ttl" int null, "signing_algorithm" text null, "signing_key_id" text null, "allowed_scopes" jsonb null, "custom_claims" jsonb null, "dpop_bound_access_tokens_required" boolean null, "disabled" boolean null, "created_at" timestamptz null, "updated_at" timestamptz null, "policy_version" int null, "metadata" jsonb null, primary key ("id"));
alter table "oauth_resources" add constraint "oauth_resources_identifier_unique" unique ("identifier");`,
  down: `drop table if exists "oauth_access_tokens" cascade;
drop table if exists "oauth_clients" cascade;
drop table if exists "oauth_client_assertions" cascade;
drop table if exists "oauth_client_resources" cascade;
drop table if exists "oauth_consents" cascade;
drop table if exists "oauth_refresh_tokens" cascade;
drop table if exists "oauth_resources" cascade;`,
});
