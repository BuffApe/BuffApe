import { defineMigration } from '@buffcore/db';

// Code check results, provenance (run, QA) on versions, and the set state `qa`. `down` returns
// any set a run holds to drafting first, so the old state check can be added back; dropping
// `run_id` drops its index.
export default defineMigration({
  name: '0002-checks-provenance',
  up: `alter table "content_sets" drop constraint "content_sets_state_check";
alter table "content_sets" add constraint "content_sets_state_check" check ("state" in ('drafting', 'qa', 'in_review', 'published', 'rolled_back'));
alter table "content_versions" add "checks" jsonb not null default '{}', add "run_id" uuid null, add "qa" jsonb null;
create index "content_versions_run_id_index" on "content_versions" ("run_id");`,
  down: `update "content_sets" set "state" = 'drafting' where "state" = 'qa';
alter table "content_sets" drop constraint "content_sets_state_check";
alter table "content_sets" add constraint "content_sets_state_check" check ("state" in ('drafting', 'in_review', 'published', 'rolled_back'));
alter table "content_versions" drop column "checks", drop column "run_id", drop column "qa";`,
});
