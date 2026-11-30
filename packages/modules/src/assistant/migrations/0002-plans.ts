import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0002-plans',
  up: 'alter table "assistant_asks" add column "plan" jsonb null;',
  down: 'alter table "assistant_asks" drop column "plan";',
});
