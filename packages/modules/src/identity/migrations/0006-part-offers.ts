import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0006-part-offers',
  up: `create table "part_offers" ("id" uuid not null, "account_id" uuid not null, "offered_by" uuid not null, "part_type" text not null, "part_id" text not null, "offer_email" citext not null, "offer_token_hash" text not null, "expires_at" timestamptz not null, "created_at" timestamptz not null, "accepted_at" timestamptz null, "revoked_at" timestamptz null, "to_account_id" uuid null, primary key ("id"));
create index "part_offers_account_id_index" on "part_offers" ("account_id");
alter table "part_offers" add constraint "part_offers_offer_token_hash_unique" unique ("offer_token_hash");`,
  down: 'drop table if exists "part_offers";',
});
