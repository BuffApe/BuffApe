import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "consents" ("id" uuid not null, "account_id" uuid not null, "profile_id" uuid null, "kind" text not null, "method" text not null, "reference" text not null, "text_version_id" uuid not null, "text_version_no" int not null, "text_locale" text not null, "given_by" uuid not null, "given_at" timestamptz not null, "withdrawn_at" timestamptz null, "withdrawn_by" uuid null, primary key ("id"));
create index "consents_account_id_index" on "consents" ("account_id");
create index "consents_profile_id_index" on "consents" ("profile_id");
create unique index "consents_in_force_unique" on "consents" ("account_id", "kind", "profile_id") nulls not distinct where "withdrawn_at" is null;`,
  down: `drop table if exists "consents" cascade;`,
});
