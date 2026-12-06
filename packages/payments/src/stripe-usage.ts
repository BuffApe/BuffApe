import { AppError, type Ctx } from '@buffcore/server';
import type { ProviderPrice, UsageInput } from './provider.ts';
import type { StripeApi, StripeObject } from './stripe-api.ts';

/** A metered price's meter and its per-unit amount (null when tiered), as Stripe has them. */
export function meteredOf(price: StripeObject): NonNullable<ProviderPrice['metered']> {
  const recurring = (price.recurring ?? {}) as StripeObject;
  const decimal = price.unit_amount_decimal;
  return {
    meter: typeof recurring.meter === 'string' && recurring.meter ? recurring.meter : null,
    transformed: price.transform_quantity != null,
    unitAmount:
      price.billing_scheme === 'tiered'
        ? null
        : typeof decimal === 'string' && decimal
          ? decimal
          : typeof price.unit_amount === 'number'
            ? String(price.unit_amount)
            : null,
  };
}

/** Whether the meter takes usage now, and sums the values it is sent (not counts or keeps the last). */
export async function meterOf(ctx: Ctx, api: StripeApi, id: string) {
  const meter = await api.find(ctx, `/billing/meters/${encodeURIComponent(id)}`);
  if (!meter) return null;
  const aggregation = meter.default_aggregation as StripeObject | null;
  return { active: meter.status === 'active', sums: aggregation?.formula === 'sum' };
}

const refused = () =>
  new AppError({ code: 'provider_error', status: 502, messageKey: 'payments.errors.provider' });

/**
 * One usage report to Stripe's Billing Meters (never legacy usage records): the meter's event
 * name and payload keys are read from the meter, so a meter set up with other keys works too.
 * Our report's ID is both the event's `identifier` and the call's idempotency key, so a send
 * retried after Stripe took it counts once.
 */
export async function sendMeterEvent(ctx: Ctx, api: StripeApi, input: UsageInput) {
  const meter = await api.find(ctx, `/billing/meters/${encodeURIComponent(input.meter)}`);
  if (meter?.status !== 'active' || typeof meter.event_name !== 'string') throw refused();
  const keyOf = (setting: unknown, fallback: string) => {
    const key = (setting as StripeObject | null)?.event_payload_key;
    return typeof key === 'string' && key ? key : fallback;
  };
  await api.post(
    ctx,
    '/billing/meter_events',
    {
      event_name: meter.event_name,
      [`payload[${keyOf(meter.customer_mapping, 'stripe_customer_id')}]`]: input.customerId,
      [`payload[${keyOf(meter.value_settings, 'value')}]`]: String(input.quantity),
      identifier: input.identifier,
      timestamp: String(Math.floor(input.at.getTime() / 1000)),
    },
    `usage-${input.identifier}`,
  );
}
