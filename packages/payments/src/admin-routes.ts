import { handle, pageOf } from '@buffcore/server';
import { getOverview, listFailedPayments, listSubscriptions } from './contract.ts';
import { CustomerEntity, toPayment, toSubscription } from './entity.ts';
import { plansOf } from './plans.ts';
import { paymentsMode } from './provider.ts';
import { meteredUsage } from './usage-read.ts';

/** The console's reads (the Owner): whether payments work, the plans, subscriptions, failures. */
export const adminRoutes = [
  handle(getOverview, async (_req, ctx) => {
    const mode = paymentsMode(ctx);
    const [counts] = await ctx.em.execute<
      { active: number; pastDue: number; canceled: number; failed: number }[]
    >(
      `select count(*) filter (where status = 'active')::int as "active",
              count(*) filter (where status = 'past_due')::int as "pastDue",
              count(*) filter (where status = 'canceled')::int as "canceled",
              (select count(*) from payments_payments where status = 'failed')::int as "failed"
         from payments_customers`,
    );
    return {
      mode,
      plans: await plansOf(ctx, mode),
      counts: { active: 0, pastDue: 0, canceled: 0, failed: 0, ...counts },
      usage: await meteredUsage(ctx, mode),
    };
  }),

  handle(listSubscriptions, async ({ query }, ctx) => {
    const rows = await ctx.em.find(
      CustomerEntity,
      {
        status: { $ne: null },
        plan: { $ne: null },
        ...(query.cursor ? { id: { $lt: query.cursor } } : {}),
      },
      { orderBy: { id: 'desc' }, limit: query.limit + 1 },
    );
    const items = rows.flatMap((row) => {
      const subscription = toSubscription(row);
      return subscription
        ? [{ ...subscription, id: row.id, accountId: row.accountId, email: row.email ?? null }]
        : [];
    });
    return pageOf(items, query.limit);
  }),

  handle(listFailedPayments, async ({ query }, ctx) => {
    const rows = await ctx.em.execute<
      {
        id: string;
        account_id: string;
        plan: string;
        amount: number;
        currency: string;
        at: Date;
        email: string | null;
      }[]
    >(
      `select p.id, p.account_id, p.plan, p.amount, p.currency, p.at, c.email
         from payments_payments p left join payments_customers c on c.account_id = p.account_id
        where p.status = 'failed' ${query.cursor ? 'and p.id < ?' : ''}
        order by p.id desc limit ?`,
      [...(query.cursor ? [query.cursor] : []), query.limit + 1],
    );
    const items = rows.map((row) => ({
      ...toPayment({ ...row, status: 'failed', at: new Date(row.at) }),
      accountId: row.account_id,
      email: row.email,
    }));
    return pageOf(items, query.limit);
  }),
];
