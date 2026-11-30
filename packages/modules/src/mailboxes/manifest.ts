import { defineModule, type ModuleManifest } from '@buffcore/server';
import { mailboxSettingsSchema } from './config.ts';
import { MailboxConnection, MailboxReaderLease } from './entities.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { privacyHooks } from './privacy.ts';
import { mailboxStatus } from './status.ts';
import { startMailboxReader } from './supervisor.ts';

/**
 * Connected mailboxes (docs/plans/mailbox-connector.md): guarded IMAP and SMTP, with a worker
 * that reads new messages through the inbound hook. Plain functions for extensions.
 */
export function mailboxesModule(): ModuleManifest {
  return defineModule({
    key: 'mailboxes',
    description:
      'Connected mailboxes with encrypted credentials and verified TLS. The worker reads one folder through the inbound hook. Send as the mailbox, count open readers, see connection status or erase a mailbox with its account. Plain functions for extensions.',
    requires: { modules: ['identity', 'notifications'] },
    worker: startMailboxReader,
    settings: mailboxSettingsSchema,
    entities: [MailboxConnection, MailboxReaderLease],
    migrations,
    contributes: [...privacyHooks, mailboxStatus],
    events: {
      mailbox_connected: { props: { side: ['imap', 'smtp', 'both'], account: 'id' } },
      mailbox_disconnected: { props: { side: ['imap', 'smtp', 'both'], account: 'id' } },
    },
    catalog: { en, es },
  });
}

export default mailboxesModule();
