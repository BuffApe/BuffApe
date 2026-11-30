import { defineMigration } from '@buffcore/db';

// Who started a draft, and its replay comparison (its answers are `ai_calls` rows).
export default defineMigration({
  name: '0005-drafts',
  up: `alter table "ai_profiles" add "created_by" text null, add "replay" jsonb null;`,
  down: `alter table "ai_profiles" drop column "created_by", drop column "replay";`,
});
