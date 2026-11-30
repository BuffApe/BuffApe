import { zId } from '@buffcore/contracts';
import { type Ctx, flowMemberCheck } from '@buffcore/server';
import { lockLiveAccount } from './lookups.ts';

export const liveFlowMember = flowMemberCheck.add(async (ctx: Ctx, accountId, memberId) => {
  if (!zId.safeParse(accountId).success || !zId.safeParse(memberId).success) return false;
  // Match the writers' order. Keep both locks through the handler and its transaction.
  if (!(await lockLiveAccount(ctx.em, accountId))) return false;
  const [member] = await ctx.em.execute<{ role: string }[]>(
    `select m.role from account_members m join users u on u.id = m.user_id
     where m.account_id = ? and m.user_id = ? for share of m`,
    [accountId, memberId],
  );
  return Boolean(member?.role);
});
