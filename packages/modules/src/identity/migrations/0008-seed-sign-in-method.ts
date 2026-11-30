import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0008-seed-sign-in-method',
  up: `alter table "users" add "sign_in_method" text null;`,
  down: `alter table "users" drop column "sign_in_method";`,
});
