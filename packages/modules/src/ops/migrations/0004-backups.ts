import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0004-backups',
  up: `create table "ops_backups" ("id" uuid not null, "kind" text not null, "at" timestamptz not null, "ok" boolean not null, "reason" text null, "object_key" text null, "bytes" bigint null, "counts" jsonb null, primary key ("id"));
alter table "ops_backups" add constraint "ops_backups_kind_check" check ("kind" in ('backup', 'restore_test'));
alter table "ops_backups" add constraint "ops_backups_reason_check" check ("reason" in ('bad_key', 'wrong_key', 'dump_failed', 'upload_failed', 'no_backup', 'missing_backup', 'download_failed', 'restore_failed', 'counts_differ', 'failed'));`,
  down: `drop table if exists "ops_backups" cascade;`,
});
