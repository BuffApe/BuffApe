import { defineMigration } from '@buffcore/db';

// A device in profile mode is an actor kind (v0.5). `down` re-keys its rows to `profile`, the
// closest kind the old check allows, so the old check can be added back.
export default defineMigration({
  name: '0002-device-actor',
  up: `alter table "audit_log" drop constraint "audit_log_actor_kind_check";
alter table "audit_log" add constraint "audit_log_actor_kind_check" check ("actor_kind" in ('member', 'profile', 'device', 'operator', 'agent', 'client', 'system'));`,
  down: `update "audit_log" set "actor_kind" = 'profile' where "actor_kind" = 'device';
alter table "audit_log" drop constraint "audit_log_actor_kind_check";
alter table "audit_log" add constraint "audit_log_actor_kind_check" check ("actor_kind" in ('member', 'profile', 'operator', 'agent', 'client', 'system'));`,
});
