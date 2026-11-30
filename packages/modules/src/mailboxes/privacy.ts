import type { Contribution } from '@buffcore/server';
import { onDeleteAccount, onExportAccount } from '../privacy/index.ts';
import { MailboxConnection } from './entities.ts';
import { stopLocalReader } from './reader-local.ts';
import { VIEW_FIELDS, viewOf } from './view.ts';

/**
 * Mailboxes' part of privacy. Deleting an account deletes its mailboxes, secrets included, in the
 * deletion's transaction. Its export lists them as a person sees them: address, hosts, state and
 * when; never the secret or the login name.
 */
export const privacyHooks: Contribution[] = [
  onExportAccount.add(async (ctx, { accountId }) => {
    const rows = await ctx.em.find(
      MailboxConnection,
      { account: accountId },
      { fields: [...VIEW_FIELDS], orderBy: { id: 'asc' } },
    );
    return rows.length ? { json: { 'mailboxes/mailboxes.json': rows.map(viewOf) } } : {};
  }),
  onDeleteAccount.add(async (ctx, { accountId }) => {
    const rows = await ctx.em.find(MailboxConnection, { account: accountId }, { fields: ['id'] });
    for (const { id } of rows) stopLocalReader(id);
    await ctx.em.nativeDelete(MailboxConnection, { account: accountId });
    return {};
  }),
];
