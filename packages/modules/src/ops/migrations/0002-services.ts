import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0002-services',
  up: `create table "ops_services" ("key" text not null, "enabled" boolean not null, "fields" jsonb not null, "secrets" text null, "tested_at" timestamptz null, "test_ok" boolean null, "test_reason" text null, "changed_at" timestamptz not null, "changed_by" text not null, primary key ("key"));`,
  down: `drop table if exists "ops_services" cascade;`,
});
