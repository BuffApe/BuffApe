import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0002-profile-gates',
  up: `create table "profile_gates" ("account_id" uuid not null, "pin_hash" text not null, primary key ("account_id"));`,
  down: `drop table if exists "profile_gates" cascade;`,
});
