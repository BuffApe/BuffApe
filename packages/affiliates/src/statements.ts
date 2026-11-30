import { AppError, type Ctx, flushOrConflict } from '@buffcore/server';
import { Payout } from './entity.ts';
import { activeAffiliate } from './links.ts';
import { settings } from './settings.ts';

export async function statement(ctx: Ctx, month: string, affiliateId?: string) {
  const start = new Date(`${month}-01T00:00:00Z`);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const rows = await ctx.em.execute<
    {
      affiliate_id: string | null;
      line_type: string;
      currency: string;
      accrued: string;
      reversed: string;
    }[]
  >(
    `select affiliate_id, line_type, currency,
    sum(case when kind = 'paid' then amount else 0 end) as accrued,
    -sum(case when kind = 'refunded' then amount else 0 end) as reversed
    from affiliates_ledger where at >= ? and at < ? ${affiliateId ? 'and affiliate_id = ?' : ''}
    group by affiliate_id, line_type, currency order by affiliate_id, currency, line_type`,
    [start, end, ...(affiliateId ? [affiliateId] : [])],
  );
  return rows.map((row) => ({
    affiliateId: row.affiliate_id,
    lineType: row.line_type,
    currency: row.currency,
    accrued: Number(row.accrued),
    reversed: Number(row.reversed),
    total: Number(row.accrued) - Number(row.reversed),
  }));
}

export async function payoutTotals(ctx: Ctx, month: string) {
  const totals = new Map<string, { affiliateId: string; currency: string; amount: number }>();
  for (const row of await statement(ctx, month)) {
    if (!row.affiliateId) continue;
    const key = `${row.affiliateId}:${row.currency}`;
    const total = totals.get(key) ?? {
      affiliateId: row.affiliateId,
      currency: row.currency,
      amount: 0,
    };
    total.amount += row.total;
    totals.set(key, total);
  }
  return [...totals.values()];
}

export async function payoutCsv(ctx: Ctx, month: string) {
  const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
  const number = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 0 });
  const headers = ['affiliate', 'month', 'currency', 'minorUnits'].map((key) =>
    ctx.t(`affiliates.csv.${key}`),
  );
  const rows = (await payoutTotals(ctx, month)).map((row) => [
    row.affiliateId,
    month,
    row.currency,
    number.format(row.amount),
  ]);
  return [headers, ...rows].map((row) => row.map(quote).join(',')).join('\r\n');
}

export async function approve(ctx: Ctx, affiliateId: string, month: string, currency: string) {
  if (ctx.actor?.kind !== 'operator' || ctx.actor.via || !ctx.actor.roles?.includes('owner'))
    throw new AppError('forbidden');
  if (settings(ctx.app).silent)
    throw new AppError({ code: 'conflict', status: 409, messageKey: 'affiliates.errors.silent' });
  await activeAffiliate(ctx, affiliateId);
  const total = (await payoutTotals(ctx, month)).find(
    (row) => row.affiliateId === affiliateId && row.currency === currency,
  );
  if (!total || total.amount <= 0) throw new AppError('bad_request');
  ctx.em.create(Payout, { affiliateId, month, currency, amount: total.amount });
  await flushOrConflict(ctx.em);
}
