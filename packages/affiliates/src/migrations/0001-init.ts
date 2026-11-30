import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "affiliates_affiliates" ("id" uuid not null, "account_id" uuid null, "email" text null, "created_at" timestamptz not null, "closed_at" timestamptz null, primary key ("id"));
create index "affiliates_affiliates_account_id_index" on "affiliates_affiliates" ("account_id");
create table "affiliates_ledger" ("id" uuid not null, "event_id" uuid not null, "line_id" uuid not null, "account_id" uuid null, "affiliate_id" uuid null, "line_type" text not null, "currency" text not null, "kind" text not null, "net" int not null, "amount" int not null, "rate" int not null, "at" timestamptz not null, primary key ("id"));
alter table "affiliates_ledger" add constraint "affiliates_ledger_event_id_unique" unique ("event_id");
create index "affiliates_ledger_line_id_index" on "affiliates_ledger" ("line_id");
create index "affiliates_ledger_account_id_index" on "affiliates_ledger" ("account_id");
create index "affiliates_ledger_affiliate_id_index" on "affiliates_ledger" ("affiliate_id");
create table "affiliates_links" ("id" uuid not null, "affiliate_id" uuid not null, "code" text not null, "placement" text not null, "clicks" int not null default 0, primary key ("id"));
create index "affiliates_links_affiliate_id_index" on "affiliates_links" ("affiliate_id");
alter table "affiliates_links" add constraint "affiliates_links_code_unique" unique ("code");
create table "affiliates_payouts" ("id" uuid not null, "affiliate_id" uuid null, "month" text not null, "currency" text not null, "amount" int not null, "approved_at" timestamptz not null, primary key ("id"));
create index "affiliates_payouts_affiliate_id_index" on "affiliates_payouts" ("affiliate_id");
alter table "affiliates_payouts" add constraint "affiliates_payouts_affiliate_id_month_currency_unique" unique ("affiliate_id", "month", "currency");
create table "affiliates_sellers" ("id" uuid not null, "account_id" uuid not null, "affiliate_id" uuid null, "link_id" uuid null, "since" timestamptz not null, "until" timestamptz not null, "rates" jsonb not null, primary key ("id"));
alter table "affiliates_sellers" add constraint "affiliates_sellers_account_id_unique" unique ("account_id");
create index "affiliates_sellers_affiliate_id_index" on "affiliates_sellers" ("affiliate_id");
create table "affiliates_terms" ("id" uuid not null, "rates" jsonb not null, "duration_months" int not null, "published_at" timestamptz not null, primary key ("id"));
create unique index affiliates_ledger_paid_unique on affiliates_ledger (line_id) where kind = 'paid';`,
  down: `drop table if exists "affiliates_affiliates" cascade;
drop table if exists "affiliates_ledger" cascade;
drop table if exists "affiliates_links" cascade;
drop table if exists "affiliates_payouts" cascade;
drop table if exists "affiliates_sellers" cascade;
drop table if exists "affiliates_terms" cascade;`,
});
