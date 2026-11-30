import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "ops_switches" ("key" text not null, "off" boolean not null, "changed_at" timestamptz not null, "changed_by" text not null, primary key ("key"));`,
  down: `drop table if exists "ops_switches" cascade;`,
});
