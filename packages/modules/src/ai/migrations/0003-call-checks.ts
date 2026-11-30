import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0003-call-checks',
  up: `alter table "ai_calls" add "checks" jsonb null;`,
  down: `alter table "ai_calls" drop column "checks";`,
});
