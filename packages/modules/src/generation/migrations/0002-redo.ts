import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0002-redo',
  up: `alter table "generation_runs" add "redo" jsonb null;`,
  down: `alter table "generation_runs" drop column "redo";`,
});
