import { defineMigration } from '@buffcore/db';

// Who saved a version last and when: `saveDraft` sets them on every save, so a draft changed in
// place names its last saver. Null on versions saved before this, which keep their starter.
export default defineMigration({
  name: '0003-saved-by',
  up: `alter table "content_versions" add "updated_by" text null, add "updated_at" timestamptz null;`,
  down: `alter table "content_versions" drop column "updated_by", drop column "updated_at";`,
});
