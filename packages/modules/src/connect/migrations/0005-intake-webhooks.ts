import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0005-intake-webhooks',
  up: `alter table "machine_keys" alter column "account_id" drop not null;
alter table "machine_keys" add column "extension" text null;
create table "connect_webhook_deliveries" ("id" uuid not null, "extension" text not null, "host" text not null, "event" text not null, "attempts" int not null default 0, "last_status" int null, "created_at" timestamptz not null, "last_attempt_at" timestamptz null, "delivered_at" timestamptz null, primary key ("id"));`,
  // Never turn a scoped intake key into a broader part key on rollback.
  down: `drop table if exists "connect_webhook_deliveries";
delete from "machine_keys" where "extension" is not null or "account_id" is null;
alter table "machine_keys" drop column "extension";
alter table "machine_keys" alter column "account_id" set not null;`,
});
