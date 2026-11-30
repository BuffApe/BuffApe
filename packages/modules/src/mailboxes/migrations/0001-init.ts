import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "mailbox_connection" ("id" uuid not null, "account" uuid null, "mail_address" text not null, "imap" jsonb null, "smtp" jsonb null, "login_name" text not null, "secret_kind" text not null, "login_secret" text not null, "state" text not null, "reason" text null, "checked_at" timestamptz null, "created_at" timestamptz not null, "uid_validity" text null, "last_uid" int null, primary key ("id"));
create index "mailbox_connection_account_index" on "mailbox_connection" ("account");
alter table "mailbox_connection" add constraint "mailbox_connection_mail_address_unique" unique ("mail_address");
alter table "mailbox_connection" add constraint "mailbox_connection_state_check" check ("state" in ('connecting', 'connected', 'needs_attention', 'off'));`,
  down: `drop table if exists "mailbox_connection" cascade;`,
});
