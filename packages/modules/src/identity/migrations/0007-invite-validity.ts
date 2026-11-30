import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0007-invite-validity',
  up: 'alter table "account_invites" add column "validity_ms" bigint null;',
  down: 'alter table "account_invites" drop column "validity_ms";',
});
