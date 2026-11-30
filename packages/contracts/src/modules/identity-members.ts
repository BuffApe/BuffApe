import { z } from 'zod';
import { cursorQuery, ok, page, zId } from '../common.ts';
import { route } from '../route.ts';
import { RightPart, RoleKey } from './identity-rights.ts';

/** An invitation works for at most this many days. */
export const INVITE_MAX_DAYS = 30;

/** In the future, and no later than `INVITE_MAX_DAYS` from now. */
const inviteExpiry = z.iso.datetime().refine((at) => {
  const ms = Date.parse(at) - Date.now();
  return ms > 0 && ms <= INVITE_MAX_DAYS * 86_400_000;
});

const inviteScope = z.object({
  part: RightPart,
  rights: z.array(z.string().min(1).max(120)).min(1).max(200),
});

export const ResendInviteInput = z.object({ link: z.literal(true).optional() });
export type ResendInviteInput = z.infer<typeof ResendInviteInput>;

export const InviteMemberInput = z
  .object({
    email: z.email().trim().max(320),
    role: RoleKey.optional(),
    scope: inviteScope.optional(),
    expiresAt: inviteExpiry,
  })
  .extend(ResendInviteInput.shape)
  .refine((v) => v.role !== undefined || v.scope !== undefined);
export type InviteMemberInput = z.infer<typeof InviteMemberInput>;

export const ChangeInviteInput = z
  .object({ role: RoleKey.nullish(), scope: inviteScope.nullish() })
  .refine((v) => v.role !== undefined || v.scope !== undefined);
export type ChangeInviteInput = z.infer<typeof ChangeInviteInput>;

/** A pending invitation's details. Only a person managing its scope can see the email. */
export const AccountInvite = z.object({
  id: zId,
  accountId: zId,
  invitedBy: zId,
  email: z.string(),
  role: z.string().nullable(),
  scope: z.object({ part: RightPart, rights: z.array(z.string()) }).nullable(),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  acceptedAt: z.iso.datetime().nullable(),
  revokedAt: z.iso.datetime().nullable(),
});
export type AccountInvite = z.infer<typeof AccountInvite>;

export const SentInvite = AccountInvite.extend({
  emailSent: z.boolean(),
  link: z.string().optional(),
});
export type SentInvite = z.infer<typeof SentInvite>;

const account = z.object({ accountId: zId });
const invitation = account.extend({ inviteId: zId });
const member = account.extend({ userId: zId });
const human = { risk: 'high', alwaysHuman: true } as const;

// Scope is in the checked body or stored invite. The shared functions enforce rights there.
export const inviteMember = route({
  method: 'POST',
  path: '/v1/accounts/:accountId/invites',
  params: account,
  body: InviteMemberInput,
  response: SentInvite,
  name: 'invite_member',
  closedBecause: "Who belongs to an account is a person's choice",
  action: human,
  noReplay: true,
  carries: ['contact'],
  description: 'Invite a person by email with an account role, rights on one part, or both.',
});
export const resendInvite = route({
  method: 'POST',
  path: '/v1/accounts/:accountId/invites/:inviteId/resend',
  params: invitation,
  body: ResendInviteInput.default({}),
  response: SentInvite,
  limit: { tries: 10, seconds: 600 },
  name: 'resend_invite',
  closedBecause: "Who belongs to an account is a person's choice",
  action: human,
  noReplay: true,
  carries: ['contact'],
  description: 'Send a fresh token for a pending invitation with its original validity window.',
});
export const changeInvite = route({
  method: 'POST',
  path: '/v1/accounts/:accountId/invites/:inviteId/change',
  params: invitation,
  body: ChangeInviteInput,
  response: AccountInvite,
  name: 'change_invite',
  closedBecause: "Who belongs to an account is a person's choice",
  action: human,
  carries: ['contact'],
  description: 'Change the role or rights a pending invite gives, within the rights you hold.',
});
export const revokeInvite = route({
  method: 'POST',
  path: '/v1/accounts/:accountId/invites/:inviteId/revoke',
  params: invitation,
  response: ok,
  name: 'revoke_invite',
  closedBecause: "Who belongs to an account is a person's choice",
  action: human,
  description:
    'The inviter or an account Owner revokes a pending invite, with the right in its scope.',
});
export const acceptInvite = route({
  method: 'POST',
  path: '/v1/account-invites/accept',
  person: true,
  body: z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }),
  response: ok,
  name: 'accept_invite',
  closedBecause: "Who belongs to an account is a person's choice",
  action: human,
  noReplay: true,
  description:
    'Accept once before expiry, signed in with the invited email. Keep your own account.',
});
export const leaveAccount = route({
  method: 'POST',
  path: '/v1/accounts/:accountId/leave',
  params: account,
  response: ok,
  name: 'leave_account',
  closedBecause: "Who belongs to an account is a person's choice",
  action: human,
  description: 'Leave this account. The last Owner stays.',
});
export const leavePart = route({
  method: 'POST',
  path: '/v1/accounts/:accountId/parts/leave',
  params: account,
  body: z.object({ part: RightPart }),
  response: ok,
  name: 'leave_part',
  closedBecause: "Who belongs to an account is a person's choice",
  action: human,
  description: 'Give up your single rights on one part. Account role and other rights stay.',
});
export const removeMember = route({
  method: 'DELETE',
  path: '/v1/accounts/:accountId/members/:userId',
  params: member,
  response: ok,
  name: 'remove_member',
  closedBecause: "Who belongs to an account is a person's choice",
  action: human,
  description: 'An account Owner removes a member. The last Owner stays.',
});
export const removePartRights = route({
  method: 'POST',
  path: '/v1/accounts/:accountId/members/:userId/part-rights/remove',
  params: member,
  body: z.object({ part: RightPart }),
  response: ok,
  name: 'remove_part_rights',
  closedBecause: "Who belongs to an account is a person's choice",
  action: human,
  description:
    'Manage people on this part: remove single rights, never an Owner or someone holding more here.',
});
export const listAccountInvites = route({
  method: 'GET',
  path: '/v1/accounts/:accountId/invites',
  params: account,
  query: cursorQuery
    .extend({
      cursor: zId.optional(),
      partType: RightPart.shape.type.optional(),
      partId: RightPart.shape.id.optional(),
    })
    .refine((v) => Boolean(v.partType) === Boolean(v.partId)),
  response: page(AccountInvite),
  name: 'list_account_invites',
  closedBecause: "Who belongs to an account is a person's choice",
  carries: ['contact'],
  description:
    'Pending invitations in a scope you can invite into. Expired invitations are excluded.',
});
