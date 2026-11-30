import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "rules" ("action" text not null, "rules" jsonb not null, "changed_at" timestamptz not null, "changed_by" text not null, primary key ("action"));`,
  down: `drop table if exists "rules" cascade;`,
});
