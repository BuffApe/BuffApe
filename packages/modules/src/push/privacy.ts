import type { Contribution } from '@buffcore/server';
import { IDENTITY_SQL } from '../identity/index.ts';
import { onDeleteAccount, onExportAccount } from '../privacy/index.ts';
import { PushToken } from './entities.ts';

interface Exported {
  id: string;
  kind: string;
  recipient_kind: string;
  recipient_id: string;
  created_at: string | Date;
  updated_at: string | Date;
}

const toExport = (r: Exported) => ({
  id: r.id,
  kind: r.kind,
  recipientKind: r.recipient_kind,
  recipientId: r.recipient_id,
  createdAt: new Date(r.created_at).toISOString(),
  updatedAt: new Date(r.updated_at).toISOString(),
});

/**
 * Push's part of privacy: an account's export lists its devices' and its members' tokens (kind
 * and dates, never the value); deleting an account deletes its devices' tokens and those of the
 * members who go with it (the deletion's `userIds`, read before identity's hook removes the
 * memberships). A profile has no tokens of its own.
 */
export const privacyHooks: Contribution[] = [
  onExportAccount.add(async (ctx, { accountId }) => {
    const rows = await ctx.em.execute<Exported[]>(
      `select id, kind, recipient_kind, recipient_id, created_at, updated_at from push_tokens
       where account_id = ? or (recipient_kind = 'member'
         and recipient_id in (select user_id from ${IDENTITY_SQL.members} m where account_id = ?))
       order by created_at, id`,
      [accountId, accountId],
    );
    return rows.length ? { json: { 'push/tokens.json': rows.map(toExport) } } : {};
  }),
  onDeleteAccount.add(async (ctx, { accountId, userIds }) => {
    await ctx.em.nativeDelete(PushToken, {
      $or: [{ accountId }, { recipientKind: 'member', recipientId: { $in: [...userIds] } }],
    });
    return {};
  }),
];
