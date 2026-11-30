import { defineMigration } from '@buffcore/db';

/**
 * Operators' passkeys (W17): the sign-in library's table, with when each last opened a sign-in,
 * and a sign-in's mark while it waits for a passkey (`signIn.operators.passkeys: 'require'`).
 */
export default defineMigration({
  name: '0004-passkeys',
  up: `create table "auth_passkeys" ("id" uuid not null, "name" text null, "public_key" text not null, "user_id" uuid not null, "credential_id" text not null, "counter" int not null, "device_type" text not null, "backed_up" boolean not null, "transports" text null, "created_at" timestamptz null, "aaguid" text null, "last_used_at" timestamptz null, primary key ("id"));
create index "auth_passkeys_user_id_index" on "auth_passkeys" ("user_id");
alter table "auth_passkeys" add constraint "auth_passkeys_credential_id_unique" unique ("credential_id");
alter table "auth_sessions" add "passkey_needed" boolean null;`,
  down: `alter table "auth_sessions" drop column "passkey_needed";
drop table if exists "auth_passkeys" cascade;`,
});
