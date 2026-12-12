import { defineMigration } from '@buffcore/db';

// Draft revisions: a random token per record's draft, replaced on every save, and the revision a
// schedule publishes. Publish first ships with this migration, so no draft or schedule exists
// before it and nothing is backfilled (a backfill would read another module's table). A schedule
// with no revision is dropped by its job. `down` drops them.
export default defineMigration({
  name: '0002-revisions',
  up: `create table "publish_revisions" ("id" uuid not null, "item_id" uuid not null, "version_id" uuid not null, "revision" text not null, primary key ("id"));
alter table "publish_revisions" add constraint "publish_revisions_item_id_unique" unique ("item_id");
alter table "publish_schedules" add "revision" text null;
`,
  down: `alter table "publish_schedules" drop column "revision";
drop table if exists "publish_revisions" cascade;`,
});
