import type { CheckResult } from '@buffcore/contracts/ops';
import { statusChecks } from '@buffcore/modules/ops';
import type { App, Ctx } from '@buffcore/server';
import { CustomerEntity } from './entity.ts';
import { itemsProblem, subscriptionItems } from './items.ts';
import { paymentsMode } from './provider.ts';
import { settingsOfPayments } from './settings.ts';
import { hasUnnamedItems } from './subscription-items.ts';

/** When the worker last read Stripe's events (`syncEvents`), as an ISO time in Redis. */
export const readKey = (app: Pick<App, 'keyPrefix'>) => `${app.keyPrefix}payments:read`;

/** The worker reads them each minute: five minutes without a read is down. */
export const READ_LATE_MS = 5 * 60_000;

/**
 * Payments' line on Operations › Status: off while payments are off, down with a live key refused
 * here or once five minutes pass without a read, unknown before the first read; the mode as its value.
 */
export async function eventsLine(ctx: Ctx): Promise<CheckResult> {
  const mode = paymentsMode(ctx);
  if (mode === 'off') return { state: 'off' };
  const value = ctx.t(`payments.status.mode.${mode}`);
  if (mode === 'refused') return { state: 'down', value };
  const read = await ctx.app.redis.get(readKey(ctx.app));
  if (!read) return { state: 'unknown', value, lastSeenAt: null };
  const late = Date.now() - Date.parse(read) > READ_LATE_MS;
  return { state: late ? 'down' : 'healthy', value, lastSeenAt: read };
}

export const paymentsStatus = statusChecks.add({
  'payments.events': { name: 'payments.status.events', check: eventsLine, screen: '/ext/payments' },
  'payments.items': { name: 'payments.status.items', check: itemsLine, screen: '/ext/payments' },
});

/** Report dashboard edits against structural rules without changing Stripe or its stored report. */
export async function itemsLine(ctx: Ctx): Promise<CheckResult> {
  const mode = paymentsMode(ctx);
  if (mode === 'off') return { state: 'off' };
  if (mode === 'refused') return { state: 'down', value: ctx.t('payments.status.mode.refused') };
  const { plans } = settingsOfPayments(ctx.app);
  const [rows, total] = await ctx.em.findAndCount(
    CustomerEntity,
    { status: { $in: ['active', 'past_due'] } },
    {
      fields: ['id', 'plan', 'items'],
      orderBy: { id: 'asc' },
      limit: 1000,
    },
  );
  const problems = rows.flatMap((row) => {
    const rule = hasUnnamedItems(row.items)
      ? 'unnamedItems'
      : itemsProblem(subscriptionItems(row), plans, true);
    return rule ? [{ id: row.id, rule }] : [];
  });
  return itemsResult(ctx, problems, total);
}

function itemsResult(
  ctx: Ctx,
  problems: { id: string; rule: string }[],
  total: number,
): CheckResult {
  const format = (value: number) => new Intl.NumberFormat(ctx.locale).format(value);
  const first = problems[0];
  if (!first)
    return total > 1000
      ? {
          state: 'unknown',
          value: ctx.t('payments.status.items.limited', {
            count: format(total),
            limit: format(1000),
          }),
        }
      : { state: 'healthy' };
  return {
    state: 'degraded',
    value: ctx.t(
      total > 1000
        ? 'payments.status.items.atLeast'
        : problems.length > 1
          ? 'payments.status.items.more'
          : 'payments.status.items.problem',
      {
        id: first.id,
        rule: ctx.t(
          first.rule === 'unnamedItems'
            ? 'payments.status.items.unnamed'
            : `payments.errors.${first.rule}`,
        ),
        count: format(problems.length),
      },
    ),
  };
}
