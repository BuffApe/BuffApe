import { defineMigration } from '@buffcore/db';

// F2.5: an actor's kind is one of the kernel's or one a package adds (identity's `actorKinds`),
// so the column takes any. Down, a kind the old check doesn't know (none before F2.5) is kept as
// `system`, so the check can be added back.
export default defineMigration({
  name: '0003-actor-kinds',
  up: `alter table "audit_log" drop constraint "audit_log_actor_kind_check";`,
  down: `update "audit_log" set "actor_kind" = 'system' where "actor_kind" not in ('member', 'profile', 'device', 'operator', 'agent', 'client', 'system');
alter table "audit_log" add constraint "audit_log_actor_kind_check" check ("actor_kind" in ('member', 'profile', 'device', 'operator', 'agent', 'client', 'system'));`,
});
