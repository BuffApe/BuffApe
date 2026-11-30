import { defineMigration } from '@buffcore/db';

// F2.5: a deletion is of an account or of one subject a package adds (`privacy.subjects`), so
// `profile_id` becomes `subject_type` and `subject_id`, and `asked_by_kind` takes any actor kind
// a package adds. Down, a request about another type of subject than a profile (none before F2.5)
// is dropped rather than read as the whole account's, and a kind the old check doesn't know is
// kept as `system`.
export default defineMigration({
  name: '0002-subjects',
  up: `alter table "privacy_requests" drop constraint "privacy_requests_asked_by_kind_check";
alter table "privacy_requests" add "subject_type" text null;
alter table "privacy_requests" rename column "profile_id" to "subject_id";
alter index "privacy_requests_profile_id_index" rename to "privacy_requests_subject_id_index";
update "privacy_requests" set "subject_type" = 'profile' where "subject_id" is not null;`,
  down: `delete from "privacy_requests" where "subject_type" is distinct from 'profile' and "subject_id" is not null;
alter table "privacy_requests" drop column "subject_type";
alter table "privacy_requests" rename column "subject_id" to "profile_id";
alter index "privacy_requests_subject_id_index" rename to "privacy_requests_profile_id_index";
update "privacy_requests" set "asked_by_kind" = 'system' where "asked_by_kind" not in ('member', 'profile', 'device', 'operator', 'agent', 'client', 'system');
alter table "privacy_requests" add constraint "privacy_requests_asked_by_kind_check" check ("asked_by_kind" in ('member', 'profile', 'device', 'operator', 'agent', 'client', 'system'));`,
});
