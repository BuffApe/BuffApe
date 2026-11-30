import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0002-flags',
  up: `alter table "inbox_items" add "severity" text null, add "decision_note" text null;
alter table "inbox_items" add constraint "inbox_items_severity_check" check ("severity" in ('low', 'medium', 'high'));`,
  down: `alter table "inbox_items" drop constraint "inbox_items_severity_check";
alter table "inbox_items" drop column "severity", drop column "decision_note";`,
});
