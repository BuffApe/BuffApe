import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0002-reader',
  up: `alter table mailbox_connection alter column last_uid type bigint;
alter table mailbox_connection add column imap_open_pid int null;`,
  down: `alter table mailbox_connection drop column imap_open_pid;
update mailbox_connection set uid_validity = null, last_uid = null where last_uid > 2147483647;
alter table mailbox_connection alter column last_uid type int;`,
});
