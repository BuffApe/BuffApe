import { createHash } from 'node:crypto';
import type { Ctx } from '@buffcore/server';
import type { ProviderPrice } from './provider.ts';
import { type PaymentsSettings, settingsOfPayments } from './settings.ts';
import type { List, StripeApi } from './stripe-api.ts';

const PORTAL_MARK = 'buffcore_payments_plans';

/** Legacy products reuse their configurations; item settings also form part of the mark. */
export function portalMark(plans: readonly ProviderPrice[], settings: PaymentsSettings['plans']) {
  const prices = plans
    .map((plan) => plan.id)
    .toSorted()
    .join(',');
  const flags = Object.entries(settings)
    .filter(([, plan]) => plan.quantity || plan.addOn || plan.metered)
    // A plan with metered prices adds its mark, so a configuration made before isn't reused.
    .map(
      ([key, plan]) => `${key}:${!!plan.quantity}:${!!plan.addOn}${plan.metered ? ':metered' : ''}`,
    )
    .toSorted();
  return flags.length
    ? createHash('sha256')
        .update(JSON.stringify([prices, flags]))
        .digest('hex')
    : prices;
}

/** A portal switch would leave a plan's metered items behind: plans with usage use change_items. */
export const portalSwitches = (
  plans: readonly ProviderPrice[],
  settings: PaymentsSettings['plans'],
) =>
  plans.length > 1 &&
  !Object.values(settings).some((plan) => plan.quantity || plan.addOn || plan.metered);

/** Item products change plans only through change_items; the portal keeps card, cancel and receipts. */
export async function portalConfiguration(
  ctx: Ctx,
  api: StripeApi,
  plans: readonly ProviderPrice[],
): Promise<string> {
  const settings = settingsOfPayments(ctx.app).plans;
  const update = portalSwitches(plans, settings);
  const mark = portalMark(plans, settings);
  // shortcut: the newest 100 active configurations are looked at; payments makes one per set of plans.
  const made = await api.get<List<{ id: string; metadata?: Record<string, string> }>>(
    ctx,
    '/billing_portal/configurations',
    { active: 'true', is_default: 'false', limit: '100' },
  );
  const found = made.data.find((config) => config.metadata?.[PORTAL_MARK] === mark);
  if (found) return found.id;
  const params: Record<string, string | string[]> = {
    'features[invoice_history][enabled]': 'true',
    'features[payment_method_update][enabled]': 'true',
    'features[subscription_cancel][enabled]': 'true',
    'features[subscription_cancel][mode]': 'at_period_end',
    'features[subscription_update][enabled]': update ? 'true' : 'false',
    [`metadata[${PORTAL_MARK}]`]: mark,
  };
  if (update) {
    params['features[subscription_update][default_allowed_updates][]'] = ['price'];
    params['features[subscription_update][proration_behavior]'] = 'create_prorations';
    [...Map.groupBy(plans, (plan) => plan.product)].forEach(([product, prices], i) => {
      params[`features[subscription_update][products][${i}][product]`] = product;
      params[`features[subscription_update][products][${i}][prices][]`] = prices.map(
        (price) => price.id,
      );
    });
  }
  return (await api.post<{ id: string }>(ctx, '/billing_portal/configurations', params)).id;
}
