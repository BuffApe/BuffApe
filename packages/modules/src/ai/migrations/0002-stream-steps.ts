import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0002-stream-steps',
  up: `alter table "ai_calls" drop constraint "ai_calls_status_check";
alter table "ai_calls" add "steps" jsonb null;
alter table "ai_calls" add constraint "ai_calls_status_check" check ("status" in ('ok', 'error', 'timeout', 'check_failed', 'killed', 'capped', 'refused', 'aborted'));
alter table "ai_profiles" add "fallback" jsonb null;`,
  down: `alter table "ai_calls" drop constraint "ai_calls_status_check";
alter table "ai_calls" drop column "steps";
update "ai_calls" set "status" = 'error' where "status" = 'aborted';
alter table "ai_calls" add constraint "ai_calls_status_check" check ("status" in ('ok', 'error', 'timeout', 'check_failed', 'killed', 'capped', 'refused'));
alter table "ai_profiles" drop column "fallback";`,
});
