import { defineMigration } from '@buffcore/db';

/**
 * Members' known devices (`signIn.newDevice: 'confirm'`), and the device a sign-in is on. Adds only.
 */
export default defineMigration({
  name: '0009-sign-in-devices',
  up: `create table "sign_in_devices" ("id" uuid not null, "user_id" uuid not null, "id_hash" text not null, "browser" text null, "system" text null, "first_seen_at" timestamptz not null, "last_seen_at" timestamptz not null, primary key ("id"));
create index "sign_in_devices_user_id_index" on "sign_in_devices" ("user_id");
create index "sign_in_devices_id_hash_index" on "sign_in_devices" ("id_hash");
alter table "sign_in_devices" add constraint "sign_in_devices_user_id_id_hash_unique" unique ("user_id", "id_hash");
alter table "auth_sessions" add "device_id" uuid null;
create index "auth_sessions_device_id_index" on "auth_sessions" ("device_id");`,
  down: `drop index if exists "auth_sessions_device_id_index";
alter table "auth_sessions" drop column "device_id";
drop table if exists "sign_in_devices" cascade;`,
});
