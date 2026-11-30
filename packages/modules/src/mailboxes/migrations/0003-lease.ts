import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0003-lease',
  up: `create table mailbox_reader_lease (mailbox uuid primary key, holder uuid not null,
    expires_at timestamptz not null, opened boolean not null,
    constraint mailbox_reader_lease_mailbox_foreign foreign key (mailbox)
      references mailbox_connection (id) on update cascade on delete cascade);
alter table mailbox_connection drop column imap_open_pid;`,
  down: `alter table mailbox_connection add column imap_open_pid int null;
drop table mailbox_reader_lease;`,
});
