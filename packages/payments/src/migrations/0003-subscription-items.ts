import { defineMigration } from '@buffcore/db';

/** One list for every reported price; unnamed entries omit plan. */
export default defineMigration({
  name: '0003-subscription-items',
  up: `alter table "payments_customers" add column "items" jsonb not null default '[]';`,
  down: `alter table "payments_customers" drop column "items";`,
});
