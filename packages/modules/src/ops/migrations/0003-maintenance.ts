import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0003-maintenance',
  up: `alter table "ops_switches" add column "back_by" timestamptz null;`,
  down: `alter table "ops_switches" drop column if exists "back_by";`,
});
