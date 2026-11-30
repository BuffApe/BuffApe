import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "payments_customers" ("id" uuid not null, "account_id" uuid not null, "customer_id" text not null, "email" text null, "subscription_id" text null, "plan" text null, "status" text null, "period_end" timestamptz null, "ending" boolean not null default false, primary key ("id"));
alter table "payments_customers" add constraint "payments_customers_account_id_unique" unique ("account_id");
alter table "payments_customers" add constraint "payments_customers_customer_id_unique" unique ("customer_id");
alter table "payments_customers" add constraint "payments_customers_subscription_id_unique" unique ("subscription_id");
create table "payments_events" ("id" text not null, "at" timestamptz not null, primary key ("id"));
create table "payments_payments" ("id" uuid not null, "account_id" uuid not null, "stripe_id" text not null, "plan" text not null, "amount" int not null, "currency" text not null, "status" text not null, "at" timestamptz not null, primary key ("id"));
create index "payments_payments_account_id_index" on "payments_payments" ("account_id");
alter table "payments_payments" add constraint "payments_payments_stripe_id_unique" unique ("stripe_id");
alter table "payments_customers" add constraint "payments_customers_status_check" check ("status" in ('active', 'past_due', 'canceled'));
alter table "payments_payments" add constraint "payments_payments_status_check" check ("status" in ('paid', 'failed'));`,
  down: `drop table if exists "payments_customers" cascade;
drop table if exists "payments_events" cascade;
drop table if exists "payments_payments" cascade;`,
});
