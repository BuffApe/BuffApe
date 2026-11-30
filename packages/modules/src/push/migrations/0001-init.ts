import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "push_tokens" ("id" uuid not null, "kind" text not null, "value" text not null, "recipient_kind" text not null, "recipient_id" uuid not null, "account_id" uuid null, "created_at" timestamptz not null, "updated_at" timestamptz not null, primary key ("id"));
create index "push_tokens_account_id_index" on "push_tokens" ("account_id");
create index "push_tokens_recipient_kind_recipient_id_index" on "push_tokens" ("recipient_kind", "recipient_id");
alter table "push_tokens" add constraint "push_tokens_kind_value_unique" unique ("kind", "value");
alter table "push_tokens" add constraint "push_tokens_kind_check" check ("kind" in ('fcm', 'apns', 'web'));
alter table "push_tokens" add constraint "push_tokens_recipient_kind_check" check ("recipient_kind" in ('member', 'operator', 'device'));`,
  down: `drop table if exists "push_tokens" cascade;`,
});
