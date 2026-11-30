import { type Ctx, hookPoint, type Subject } from '@buffcore/server';

export type MembershipStep =
  | 'invite_member'
  | 'resend_invite'
  | 'change_invite'
  | 'revoke_invite'
  | 'accept_invite'
  | 'leave_account'
  | 'leave_part'
  | 'remove_member'
  | 'remove_part_rights'
  | 'set_rights'
  | 'save_role'
  | 'remove_role';

export interface MembershipChange {
  step: MembershipStep;
  accountId: string;
  inviteId?: string;
  userId?: string;
  /** The affected member, when the change is about a membership. */
  memberId?: string;
  part?: Subject;
  /** The part departure removed a membership left with no role or rights. */
  ended?: true;
}

/** In the write's transaction: subscribers may enqueue work using this context. No contacts or tokens. */
export const onMembershipChanged = hookPoint<(ctx: Ctx, change: MembershipChange) => Promise<void>>(
  'identity.onMembershipChanged',
  'all',
);

/**
 * The product's page to accept an invitation in its app (e.g. `https://app.example.com/invites`).
 * It never sees the token: identity adds it after `#` in the email or the requesting member's
 * response. The email has no link when no package answers.
 */
export const inviteLink = hookPoint<(ctx: Ctx) => Promise<string | null>>(
  'identity.inviteLink',
  'first',
);
