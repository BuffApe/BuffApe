import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0002-paused',
  up: `alter table "profiles" add "paused_at" timestamptz null;`,
  down: `alter table "profiles" drop column "paused_at";`,
});
