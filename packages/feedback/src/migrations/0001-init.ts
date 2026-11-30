import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0001-init',
  up: `create table "feedback_items" ("id" uuid not null, "account_id" uuid not null, "user_id" uuid not null, "feedback_text" text not null, "sent_at" timestamptz not null, "closed_at" timestamptz null, primary key ("id"));
create index "feedback_items_account_id_index" on "feedback_items" ("account_id");
create index "feedback_items_user_id_index" on "feedback_items" ("user_id");`,
  down: `drop table if exists "feedback_items" cascade;`,
});
