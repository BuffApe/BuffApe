import type { Ctx, JobDef } from '@buffcore/server';
import { applyEvent } from './apply.ts';
import { paymentsMode, providerOf } from './provider.ts';
import { readKey } from './status.ts';

export const SYNC = 'payments.sync';
export const DELETE_CUSTOMER = 'payments.delete_customer';

/**
 * Read Stripe's new events and apply each once, oldest first. Each event's ID is written in the
 * transaction of its changes, so one already applied is skipped, and two reads at once apply it
 * once. Nothing a request sends is trusted: every event comes from Stripe's API, by the secret key.
 */
export async function syncEvents(ctx: Ctx): Promise<void> {
  const mode = paymentsMode(ctx);
  if (mode !== 'test' && mode !== 'live') return;
  const provider = providerOf(ctx);
  const [last] = await ctx.em.execute<{ id: string }[]>(
    'select id from payments_events order by at desc limit 1',
  );
  for (const event of await provider.events(ctx, last?.id ?? null)) {
    await ctx.em.transactional(async (em) => {
      const [fresh] = await em.execute<{ id: string }[]>(
        'insert into payments_events (id, at) values (?, clock_timestamp()) on conflict do nothing returning id',
        [event.id],
      );
      if (fresh) await applyEvent({ ...ctx, em }, provider, event);
    });
  }
  // Status's line: when the events were last read.
  await ctx.app.redis.set(readKey(ctx.app), new Date().toISOString());
  // A day before Stripe forgets them, so the newest one left is still a cursor Stripe knows.
  await ctx.em.execute(`delete from payments_events where at < now() - interval '29 days'`);
}

/**
 * The worker reads Stripe's events each minute: so `ape dev`, and a server Stripe can't reach,
 * need no public address. Stripe's webhook (`check_events`) has it read them at once.
 */
export const jobs: JobDef[] = [
  { name: SYNC, every: '* * * * *', run: (_payload, ctx) => syncEvents(ctx) },
  // A deleted account's customer goes from Stripe too, which ends its subscription at once. With
  // payments off it fails, and waits in Failed jobs: Stripe would go on charging.
  {
    name: DELETE_CUSTOMER,
    run: (payload, ctx) =>
      providerOf(ctx).deleteCustomer(ctx, (payload as { customerId: string }).customerId),
  },
];
