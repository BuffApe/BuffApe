import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-asks',
  up: `create table "assistant_asks" (
    "id" uuid not null, "operator_id" uuid not null, "question" text not null,
    "state" text check ("state" in ('asking', 'answered', 'failed')) not null default 'asking',
    "answer" jsonb null, "call_id" uuid null, "created_at" timestamptz not null,
    "answered_at" timestamptz null, primary key ("id")
  );
  create index "assistant_asks_operator_id_index" on "assistant_asks" ("operator_id");
  create index "assistant_asks_created_at_index" on "assistant_asks" ("created_at");`,
  down: 'drop table if exists "assistant_asks" cascade;',
});
