import { defineExtension } from '@buffcore/server';
import { adminRoutes } from './admin-routes.ts';
import {
  CustomerEntity,
  EventEntity,
  PaymentEntity,
  PaymentLineEntity,
  UsageEntity,
} from './entity.ts';
import { itemEvent } from './items.ts';
import { DEFAULT_LINE_TYPES, lineEvent } from './line-events.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { serverLanguages } from './locales/lang/index.ts';
import migrations from './migrations/index.ts';
import { paymentsPrivacy } from './privacy.ts';
import { routes } from './routes.ts';
import { meteredKeys, meteredPrice, type PaymentsSettings, paymentsSettings } from './settings.ts';
import { paymentsStatus } from './status.ts';
import { jobs } from './sync.ts';
import { usageJobs } from './usage.ts';

export { changeItems, paymentOf, subscriptionOf } from './billing.ts';
export type { MeteredUsage, SubscriptionItem } from './contract.ts';
export { paidLineOf, paidLinesOf } from './lines.ts';
export { deletePayments, exportPayments } from './privacy.ts';
export type { PaymentProvider } from './provider.ts';
export { type PaymentsSettings, paymentsSettings } from './settings.ts';
export { reportUsage, type UsageReport } from './usage.ts';

/**
 * The payments extension (its guide is the package's README): the product's plans and one-off
 * payments through Stripe Checkout, the customer portal, and failed payments in the console. It
 * holds the address each customer gave Stripe (`contact`) and calls Stripe's API only. Its line on
 * Operations › Status says when Stripe's events were last read.
 */
export default defineExtension({
  key: 'payments',
  description:
    'Plans and one-off payments through Stripe Checkout, the customer portal to change or cancel, and failed payments in the console; test mode by default.',
  requires: { buffcore: '>=0.8.0 <0.9.0' },
  reads: ['contact'],
  hosts: ['api.stripe.com'],
  offers: ['payments.start_checkout'],
  settings: paymentsSettings,
  entities: [CustomerEntity, PaymentEntity, EventEntity, PaymentLineEntity, UsageEntity],
  migrations,
  routes: [...routes, ...adminRoutes],
  jobs: [...jobs, ...usageJobs],
  events: {
    'payments.subscription_changed': {
      subject: 'payments_customer',
      props: { status: ['active', 'past_due', 'canceled'] },
    },
    'payments.paid': { subject: 'payment' },
    'payments.payment_failed': { subject: 'payment' },
  },
  eventsFromSettings: (settings) => {
    const types = [
      ...new Set([
        ...DEFAULT_LINE_TYPES,
        ...Object.values((settings as PaymentsSettings).lineTypes),
        ...meteredKeys((settings as PaymentsSettings).plans).flatMap(
          (key) => meteredPrice((settings as PaymentsSettings).plans, key)?.lineType ?? [],
        ),
      ]),
    ];
    return {
      'payments.line_paid': lineEvent(types),
      'payments.line_refunded': lineEvent(),
      'payments.item_changed': itemEvent(Object.keys((settings as PaymentsSettings).plans)),
    };
  },
  contributes: [...paymentsPrivacy, paymentsStatus],
  catalog: { en, es, ...serverLanguages },
});
