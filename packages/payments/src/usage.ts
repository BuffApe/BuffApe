import { uuidv7 } from '@buffcore/db';
import { AppError, type Ctx, enqueue, type JobDef } from '@buffcore/server';
import { CustomerEntity, UsageEntity } from './entity.ts';
import { itemError, subscriptionItems } from './items.ts';
import { providerOf } from './provider.ts';
import { meteredKeys, settingsOfPayments } from './settings.ts';

export const SEND_USAGE = 'payments.send_usage';

/** Stripe's meters take usage up to 35 days old and 5 minutes ahead. */
const OLDEST_MS = 35 * 24 * 60 * 60_000;
const AHEAD_MS = 5 * 60_000;
/** Within Stripe's 24-hour idempotency window, with an hour to spare. */
const RESEND_MS = 23 * 60 * 60_000;

export interface UsageReport {
  /** The metered price's lookup key: one the account's plan names. */
  price: string;
  /** Whole units, at least 1. */
  quantity: number;
  /** When the usage happened. */
  at: Date;
  /** Unique per report, across the product: the record it was measured from (`run-<id>`). */
  key: string;
}

const refused = (key: string) =>
  new AppError({ code: 'validation_failed', status: 400, messageKey: `payments.errors.${key}` });

/**
 * For the product's server code only (no route or tool reports usage): usage of one of the
 * account's metered prices. It writes one row per `key` with its send job, in one transaction.
 * The same report again counts nothing (`counted: false`) and queues the send again if Stripe
 * hasn't taken it; the same key with another account, price or quantity is refused. A job tells
 * Stripe and retries a refused or failed send with backoff; the caller never needs to.
 */
export async function reportUsage(
  ctx: Ctx,
  accountId: string,
  { price, quantity, at, key }: UsageReport,
): Promise<{ id: string; counted: boolean }> {
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw refused('usageQuantity');
  const time = at instanceof Date ? at.getTime() : Number.NaN;
  if (!(Date.now() - time <= OLDEST_MS && time - Date.now() <= AHEAD_MS))
    throw refused('usageTime');
  if (typeof key !== 'string' || !key || key.length > 200) throw refused('usageKey');
  const row = await ctx.em.findOne(CustomerEntity, { accountId });
  if (!row?.subscriptionId || !row.status || row.status === 'canceled')
    throw itemError('noSubscription');
  const plans = subscriptionItems(row).map((item) => item.plan);
  if (!meteredKeys(settingsOfPayments(ctx.app).plans, plans).includes(price))
    throw itemError('meteredNotInPlan');
  // The row and its send job commit together, or neither does.
  return ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    const [made] = await em.execute<{ id: string }[]>(
      `insert into payments_usage (id, account_id, price, quantity, at, key, reported_at)
       values (?, ?, ?, ?, ?, ?, now()) on conflict (key) do nothing returning id`,
      [uuidv7(), accountId, price, quantity, at, key],
    );
    if (made) {
      await enqueue(tx, SEND_USAGE, { id: made.id }, { key: made.id });
      return { id: made.id, counted: true };
    }
    const [first] = await em.execute<
      { id: string; account_id: string; price: string; quantity: number; state: string }[]
    >('select id, account_id, price, quantity, state from payments_usage where key = ?', [key]);
    // A key another report holds, for other usage, is a caller's bug: say so, never drop it quietly.
    if (
      !first ||
      first.account_id !== accountId ||
      first.price !== price ||
      first.quantity !== quantity
    )
      throw itemError('usageKeyTaken');
    // A report not yet taken is queued again (one waits at a time), so nothing stays unsent.
    if (first.state !== 'taken') await enqueue(tx, SEND_USAGE, { id: first.id }, { key: first.id });
    return { id: first.id, counted: false };
  });
}

/**
 * Send one report to Stripe's meter and mark it taken. A failure is written on the row outside
 * the job's transaction (which rolls back), then thrown, so the queue tries again later.
 */
export async function sendUsage(ctx: Ctx, id: string): Promise<void> {
  const row = await ctx.em.findOne(UsageEntity, { id });
  if (!row || row.state === 'taken') return;
  const customer = await ctx.em.findOne(CustomerEntity, { accountId: row.accountId });
  if (!customer) return; // the account went, and its customer with it
  // Stripe dedups a resend for about a day: past that, a report whose send was ever started (it
  // may have reached Stripe) is never sent again. Billing too little, shown, beats billing twice.
  // Measured from when it was reported, which is never later than its first send.
  if (row.attempts > 0 && Date.now() - row.reportedAt.getTime() > RESEND_MS) {
    Object.assign(row, { state: 'failed', error: 'too_late' });
    await ctx.em.flush();
    return;
  }
  try {
    const provider = providerOf(ctx);
    const price = (await provider.prices(ctx, [row.price])).get(row.price);
    if (!price?.metered?.meter) throw itemError('notMetered');
    // The send is recorded, committed on its own, before Stripe is called: a job that dies after
    // Stripe took it still leaves the mark the guard above reads.
    await ctx.app.orm.em
      .fork()
      .execute('update payments_usage set attempts = attempts + 1 where id = ?', [id]);
    await provider.sendUsage(ctx, {
      meter: price.metered.meter,
      customerId: customer.customerId,
      quantity: row.quantity,
      at: row.at,
      identifier: row.id,
    });
  } catch (error) {
    const code = error instanceof AppError ? error.code : 'failed';
    await ctx.app.orm.em
      .fork()
      .execute(
        `update payments_usage set state = 'failed', error = ? where id = ? and state <> 'taken'`,
        [code, id],
      );
    throw error;
  }
  // Only these columns: `attempts` is the fork's.
  await ctx.em.execute(
    `update payments_usage set state = 'taken', error = null, taken_at = now() where id = ?`,
    [id],
  );
}

/** Waits of 1, 5 and 30 minutes, then 2 hours: about ten hours before it waits in Failed jobs. */
export const usageJobs: JobDef[] = [
  {
    name: SEND_USAGE,
    tries: 8,
    run: (payload, ctx) => sendUsage(ctx, (payload as { id: string }).id),
  },
];
