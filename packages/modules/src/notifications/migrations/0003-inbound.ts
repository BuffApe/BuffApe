import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0003-inbound',
  up: `create table "notification_inbound" ("key" text not null, "state" text not null, "attempts" int not null default 0, "at" timestamptz not null, primary key ("key"));
create index "notification_inbound_at_index" on "notification_inbound" ("at");
alter table "notification_inbound" add constraint "notification_inbound_state_check" check ("state" in ('done', 'failed'));`,
  down: `drop table if exists "notification_inbound" cascade;`,
});
