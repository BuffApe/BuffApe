import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "waitlist_entries" ("id" uuid not null, "email" text not null, "referral_code" text not null, "referred_by" uuid null, "source" text null, "locale" text not null, "referrals" int not null default 0, "joined_at" timestamptz not null, "confirmed_at" timestamptz null, "invited_at" timestamptz null, primary key ("id"));
alter table "waitlist_entries" add constraint "waitlist_entries_email_unique" unique ("email");
alter table "waitlist_entries" add constraint "waitlist_entries_referral_code_unique" unique ("referral_code");
create index "waitlist_entries_referred_by_index" on "waitlist_entries" ("referred_by");`,
  down: `drop table if exists "waitlist_entries" cascade;`,
});
