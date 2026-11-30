import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0005-backup-restores',
  up: `alter table "ops_backups" drop constraint "ops_backups_kind_check";
alter table "ops_backups" add constraint "ops_backups_kind_check" check ("kind" in ('backup', 'restore_test', 'restore'));`,
  // Going down forgets the restores: the older check refuses their rows.
  down: `delete from "ops_backups" where "kind" = 'restore';
alter table "ops_backups" drop constraint "ops_backups_kind_check";
alter table "ops_backups" add constraint "ops_backups_kind_check" check ("kind" in ('backup', 'restore_test'));`,
});
