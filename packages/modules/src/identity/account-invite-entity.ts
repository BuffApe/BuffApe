import type { InviteMemberInput } from '@buffcore/contracts/identity';
import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';

/** Joining an existing account, separate from the old sign-up invite codes. */
export const AccountInvite = defineEntity({
  name: 'AccountInvite',
  tableName: 'account_invites',
  properties: {
    id: primaryId(),
    accountId: p.uuid().index(),
    invitedBy: p.uuid(),
    inviteEmail: p.text().columnType('citext'),
    role: p.text().nullable(),
    scope: p.json<NonNullable<InviteMemberInput['scope']>>().nullable(),
    inviteTokenHash: p.text().unique(),
    expiresAt: p.datetime(),
    validityMs: p.bigint('number').nullable(),
    createdAt: p.datetime().onCreate(() => new Date()),
    acceptedAt: p.datetime().nullable(),
    revokedAt: p.datetime().nullable(),
  },
});
markSensitive('AccountInvite', { inviteEmail: 'contact', inviteTokenHash: 'secret' });
