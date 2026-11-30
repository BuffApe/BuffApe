import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "notifications" ("id" uuid not null, "kind" text not null, "channel" text not null, "recipient_kind" text not null, "recipient_id" uuid not null, "account_id" uuid null, "profile_id" uuid null, "locale" text not null, "status" text not null, "reason" text null, "message_id" text null, "data" jsonb null, "title" text null, "body" text null, "link" text null, "read_at" timestamptz null, "created_at" timestamptz not null, "updated_at" timestamptz not null, primary key ("id"));
create index "notifications_account_id_index" on "notifications" ("account_id");
create index "notifications_message_id_index" on "notifications" ("message_id");
create index "notifications_recipient_id_channel_created_at_index" on "notifications" ("recipient_id", "channel", "created_at");
create table "notification_settings" ("user_id" uuid not null, "off" jsonb not null, "quiet_hours" jsonb null, "updated_at" timestamptz not null, primary key ("user_id"));
alter table "notifications" add constraint "notifications_channel_check" check ("channel" in ('email', 'push', 'in-app'));
alter table "notifications" add constraint "notifications_recipient_kind_check" check ("recipient_kind" in ('member', 'operator', 'device'));
alter table "notifications" add constraint "notifications_status_check" check ("status" in ('queued', 'held', 'sent', 'delivered', 'bounced', 'failed'));`,
  down: `drop table if exists "notifications" cascade;
drop table if exists "notification_settings" cascade;`,
});
