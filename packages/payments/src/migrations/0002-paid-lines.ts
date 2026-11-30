import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0002-paid-lines',
  up: `create table "payments_payment_lines" ("id" uuid not null, "account_id" uuid not null, "invoice_id" text not null, "provider_line_id" text not null, "line_type" text not null, "amount" int not null, "tax" int not null default 0, "currency" text not null, "period_start" timestamptz null, "period_end" timestamptz null, "paid_at" timestamptz not null, "refunded_at" timestamptz null, "refunded_amount" int not null default 0, "refunded_tax" int not null default 0, primary key ("id"));
create index "payments_payment_lines_account_id_index" on "payments_payment_lines" ("account_id");
create index "payments_payment_lines_invoice_id_index" on "payments_payment_lines" ("invoice_id");
alter table "payments_payment_lines" add constraint "payments_payment_lines_provider_line_id_unique" unique ("provider_line_id");`,
  down: `drop table if exists "payments_payment_lines" cascade;`,
});
