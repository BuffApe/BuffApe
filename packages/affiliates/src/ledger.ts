import type { EventDelivery } from '@buffcore/modules/events';
import { paidLineOf } from '@buffcore/payments';
import type { Ctx, JobDef } from '@buffcore/server';
import { Affiliate, Ledger, Seller } from './entity.ts';

/** Minor units: nearest integer, half away from zero, using integers throughout. */
export function commission(net: number, rate: number): number {
  const n = BigInt(net);
  return Number(((n < 0n ? -n : n) * BigInt(rate) + 5000n) / 10_000n) * (n < 0n ? -1 : 1);
}

export async function recordCommission(ctx: Ctx, event: EventDelivery) {
  await ctx.em.transactional(async (em) => {
    const lineId = String(event.props.lineId);
    await em.execute('select pg_advisory_xact_lock(hashtext(?))', [`affiliates:${lineId}`]);
    if (await em.count(Ledger, { eventId: event.id })) return;
    const line = await paidLineOf(em, lineId);
    if (!line || line.amount <= 0) return;
    if (event.name === 'payments.line_paid') await accrue({ ...ctx, em }, event, line);
    else await reverse({ ...ctx, em }, event, line);
  });
}

type PaidLine = NonNullable<Awaited<ReturnType<typeof paidLineOf>>>;
async function accrue(ctx: Ctx, event: EventDelivery, line: PaidLine) {
  if (await ctx.em.count(Ledger, { lineId: line.id, kind: 'paid' })) return;
  const seller = await ctx.em.findOne(Seller, { accountId: line.accountId });
  if (!seller?.affiliateId || line.paidAt < seller.since || line.paidAt >= seller.until) return;
  const affiliate = await ctx.em.findOne(Affiliate, { id: seller.affiliateId });
  if (!affiliate || (affiliate.closedAt && line.paidAt >= affiliate.closedAt)) return;
  const rate = Object.hasOwn(seller.rates, line.lineType) ? (seller.rates[line.lineType] ?? 0) : 0;
  ctx.em.create(Ledger, {
    eventId: event.id,
    lineId: line.id,
    accountId: line.accountId,
    affiliateId: seller.affiliateId,
    lineType: line.lineType,
    currency: line.currency,
    kind: 'paid',
    net: line.amount,
    amount: commission(line.amount, rate),
    rate,
    at: line.paidAt,
  });
}

async function reverse(ctx: Ctx, event: EventDelivery, line: PaidLine) {
  const original = await ctx.em.findOne(Ledger, { lineId: line.id, kind: 'paid' });
  if (!original) {
    // Backfill the original accrual if delivery order brings the refund first.
    await accrue(ctx, { ...event, id: line.id, at: line.paidAt.toISOString() }, line);
    await ctx.em.flush();
  }
  const paid = original ?? (await ctx.em.findOne(Ledger, { lineId: line.id, kind: 'paid' }));
  if (!paid) return;
  const rows = await ctx.em.find(Ledger, { lineId: line.id });
  const net = rows.reduce((sum, row) => sum + row.net, 0) - Number(event.props.amount);
  const amount = commission(net, paid.rate) - rows.reduce((sum, row) => sum + row.amount, 0);
  ctx.em.create(Ledger, {
    eventId: event.id,
    lineId: line.id,
    accountId: paid.accountId,
    affiliateId: paid.affiliateId,
    lineType: paid.lineType,
    currency: paid.currency,
    kind: 'refunded',
    net: -Number(event.props.amount),
    amount,
    rate: paid.rate,
    at: new Date(event.at),
  });
}

export const jobs: JobDef[] = ['payments.line_paid', 'payments.line_refunded'].map((on) => ({
  name: `affiliates.${on.endsWith('line_paid') ? 'accrue' : 'reverse'}`,
  on,
  run: (payload, ctx) => recordCommission(ctx, payload as EventDelivery),
}));
