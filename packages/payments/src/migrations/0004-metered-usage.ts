import { defineMigration } from '@buffcore/db';

/** Usage reports, one per key; and when each subscription's period began. Adds only. */
export default defineMigration({
  name: '0004-metered-usage',
  up: `alter table "payments_customers" add column "period_start" timestamptz null;
create table "payments_usage" ("id" uuid not null, "account_id" uuid not null, "price" text not null, "quantity" int not null, "at" timestamptz not null, "key" text not null, "state" text not null default 'pending', "attempts" int not null default 0, "error" text null, "reported_at" timestamptz not null, "taken_at" timestamptz null, primary key ("id"));
create index "payments_usage_account_id_index" on "payments_usage" ("account_id");
alter table "payments_usage" add constraint "payments_usage_key_unique" unique ("key");
alter table "payments_usage" add constraint "payments_usage_state_check" check ("state" in ('pending', 'taken', 'failed'));`,
  down: `drop table if exists "payments_usage" cascade;
alter table "payments_customers" drop column "period_start";`,
});
