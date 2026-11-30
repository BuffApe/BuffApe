import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0002-incidents',
  up: `create table "notification_incidents" ("id" uuid not null, "key" text not null, "name" text not null, "state" text not null, "started_at" timestamptz not null, "recovered_at" timestamptz null, "link" text null, primary key ("id"));
create unique index "notification_incidents_open_key" on "notification_incidents" ("key") where "recovered_at" is null;
alter table "notification_settings" add "urgent_alerts" boolean not null default true, add "alert_digest" boolean not null default false;
alter table "notification_incidents" add constraint "notification_incidents_state_check" check ("state" in ('down', 'degraded', 'unknown'));`,
  down: `drop table if exists "notification_incidents" cascade;
alter table "notification_settings" drop column "urgent_alerts", drop column "alert_digest";`,
});
