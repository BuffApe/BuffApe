import { defineMigration } from '@buffcore/db';

/**
 * Rights in an account (W9): the account's own roles (a preset it changed, or one it made) and
 * each member's single rights besides their role. Two columns, no table: both go with the account
 * or the membership they belong to.
 */
export default defineMigration({
  name: '0003-rights',
  up: `alter table "accounts" add "roles" jsonb not null default '{}';
alter table "account_members" add "rights" jsonb not null default '[]';`,
  down: `alter table "account_members" drop column "rights";
alter table "accounts" drop column "roles";`,
});
