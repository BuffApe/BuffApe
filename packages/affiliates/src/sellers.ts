import { findAccount, type Signup } from '@buffcore/modules/identity';
import { AppError, type Ctx } from '@buffcore/server';
import { Affiliate, Link, Terms } from './entity.ts';
import { activeAffiliate, COOKIE, referralOf } from './links.ts';

/** Calendar months in UTC, clamped to the last day (January 31 + one month is February 28/29). */
export function monthsAfter(at: Date, months: number): Date {
  const until = new Date(at);
  until.setUTCDate(1);
  until.setUTCMonth(until.getUTCMonth() + months);
  const end = new Date(until);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  until.setUTCDate(Math.min(at.getUTCDate(), end.getUTCDate()));
  return until;
}

export async function assignSeller(
  ctx: Ctx,
  accountId: string,
  affiliateId: string,
  at: Date,
  linkId: string | null = null,
) {
  await activeAffiliate(ctx, affiliateId);
  const [terms] = await ctx.em.find(Terms, {}, { orderBy: { id: 'desc' }, limit: 1 });
  if (!terms)
    throw new AppError({ code: 'conflict', status: 409, messageKey: 'affiliates.errors.terms' });
  const inserted = await ctx.em.execute<{ id: string }[]>(
    `insert into affiliates_sellers (id, account_id, affiliate_id, link_id, since, until, rates)
    values (gen_random_uuid(), ?, ?, ?, ?, ?, ?) on conflict (account_id) do nothing returning id`,
    [
      accountId,
      affiliateId,
      linkId,
      at,
      monthsAfter(at, terms.durationMonths),
      JSON.stringify(terms.rates),
    ],
  );
  if (!inserted.length)
    throw new AppError({
      code: 'conflict',
      status: 409,
      messageKey: 'affiliates.errors.sellerExists',
    });
}

export async function signupSeller(ctx: Ctx, signup: Signup) {
  const code = referralOf(ctx.app, signup.cookies[COOKIE], signup.at);
  if (!code) return;
  const link = await ctx.em.findOne(Link, { code });
  if (!link || !(await ctx.em.findOne(Affiliate, { id: link.affiliateId, closedAt: null }))) return;
  if (!(await ctx.em.count(Terms, {}))) return;
  await assignSeller(ctx, signup.accountId, link.affiliateId, signup.at, link.id);
}

export async function register(ctx: Ctx, accountId: string, affiliateId: string) {
  if (!(await findAccount(ctx.em, accountId))) throw new AppError('not_found');
  await assignSeller(ctx, accountId, affiliateId, new Date());
}
