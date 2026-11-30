import type { resendEmailCheck } from '@buffcore/contracts/identity';
import { AppError, type Ctx, type Describe, notFound } from '@buffcore/server';
import { getAuth } from './auth.ts';
import { Account } from './entities.ts';

/**
 * Resending the email check (People's safe action, v0.6): a member who hasn't confirmed their
 * address gets a new code, through the sign-in library as at sign-up, in their language. The new
 * code replaces the earlier one (the library keeps one per address). Invite codes are shown once
 * and never emailed, so this is BuffCore's "resend the invite".
 */

/** The address is confirmed already: there is nothing to check. */
export const emailConfirmed = new AppError({
  code: 'email_confirmed',
  status: 409,
  messageKey: 'identity.errors.emailConfirmed',
});

/** Email a new code to a member of the account whose address isn't confirmed. */
export async function resendCheck(ctx: Ctx, accountId: string, userId: string): Promise<void> {
  const [member] = await ctx.em.execute<{ email: string; email_verified: boolean }[]>(
    `select u.email, u.email_verified from account_members m join users u on u.id = m.user_id
     where m.account_id = ? and m.user_id = ?`,
    [accountId, userId],
  );
  if (!member) throw notFound();
  if (member.email_verified) throw emailConfirmed;
  await getAuth(ctx.app).api.sendVerificationOTP({
    body: { email: member.email, type: 'email-verification' },
  });
}

/** What resending changes, for its AI draft: the account by display ID, never the address. */
export const describeResend: Describe<typeof resendEmailCheck> = async ({ params }, ctx) => {
  const account = await ctx.em.findOne(Account, { id: params.accountId });
  return {
    effects: [
      ctx.t('identity.effects.resendEmailCheck', {
        account: account?.displayId ?? params.accountId,
      }),
      ctx.t('identity.effects.resendEarlier'),
    ],
    undo: ctx.t('identity.undo.resendEmailCheck'),
  };
};
