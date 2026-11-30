import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0005-account-invites',
  up: `create table "account_invites" ("id" uuid not null, "account_id" uuid not null, "invited_by" uuid not null, "invite_email" citext not null, "role" text null, "scope" jsonb null, "invite_token_hash" text not null, "expires_at" timestamptz not null, "created_at" timestamptz not null, "accepted_at" timestamptz null, "revoked_at" timestamptz null, primary key ("id"));
create index "account_invites_account_id_index" on "account_invites" ("account_id");
alter table "account_invites" add constraint "account_invites_invite_token_hash_unique" unique ("invite_token_hash");`,
  down: 'drop table if exists "account_invites";',
});
