import { defineMigration } from '@buffcore/db';

/** A note written as a profile on a shared device names it; a note may show an uploaded image. */
export default defineMigration({
  name: '0002-profiles-and-images',
  up: `alter table "notes" add column "profile_id" uuid null, add column "image_id" uuid null;
create index "notes_profile_id_index" on "notes" ("profile_id");`,
  down: `drop index if exists "notes_profile_id_index";
alter table "notes" drop column if exists "profile_id", drop column if exists "image_id";`,
});
