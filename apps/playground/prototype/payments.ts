// The payments extension's screens (@buffcore/payments, E3): the app's plan and billing screen
// (choosing a plan, to Stripe Checkout; the plan, to Stripe's portal; a failed payment; a one-off
// purchase), and the Owner's Payments in the console. Added in `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import type * as app from '../app/src/prototype/views.ts';
import {
  endingBilling,
  noBilling,
  pastDueBilling,
  paymentPlans,
  paymentsCounts,
  paymentsFailed,
  paymentsSubscriptions,
  subscribedBilling,
} from './data/payments.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const billing = { billing: noBilling, onSelect: tap, onCheckout: tap, onManage: tap, onBack: tap };
const owner = {
  mode: 'test' as const,
  counts: paymentsCounts,
  plans: paymentPlans,
  tab: 'subscriptions' as const,
  onTab: tap,
  subscriptions: paymentsSubscriptions,
  failed: paymentsFailed,
};

export const paymentsScenes: SceneInput<{ app: typeof app; admin: typeof admin }>[] = [
  {
    key: 'payments-choose',
    title: 'Payments · choosing a plan, on to Stripe Checkout (test mode)',
    surface: 'app',
    view: 'BillingView',
    props: { ...billing, selected: 'playground_plus' },
  },
  {
    key: 'payments-confirming',
    title: 'Payments · back from Checkout, while Stripe confirms',
    surface: 'app',
    view: 'BillingView',
    props: { ...billing, confirming: true },
  },
  {
    key: 'payments-subscribed',
    title: 'Payments · the plan, its renewal, and the way to Stripe’s portal',
    surface: 'app',
    view: 'BillingView',
    props: { ...billing, billing: subscribedBilling },
  },
  {
    key: 'payments-ending',
    title: 'Payments · cancelled in the portal: on until the period ends',
    surface: 'app',
    view: 'BillingView',
    props: { ...billing, billing: endingBilling },
  },
  {
    key: 'payments-failed',
    title: 'Payments · a failed payment, and the card to update',
    surface: 'app',
    view: 'BillingView',
    props: { ...billing, billing: pastDueBilling },
  },
  {
    key: 'payments-one-off',
    title: 'Payments · a one-off purchase, opening Checkout',
    surface: 'app',
    view: 'BillingView',
    props: {
      ...billing,
      billing: { ...subscribedBilling, paid: [] },
      opening: 'playground_credits',
    },
  },
  {
    key: 'payments-off',
    title: 'Payments · not set up yet',
    surface: 'app',
    view: 'BillingView',
    props: { ...billing, billing: { ...noBilling, mode: 'off' } },
  },
  {
    key: 'payments-admin',
    title: 'Payments · the Owner sees each subscription and its state (an audited read)',
    surface: 'admin',
    view: 'PaymentsView',
    props: owner,
  },
  {
    key: 'payments-admin-failed',
    title: 'Payments · failed payments, which Stripe retries',
    surface: 'admin',
    view: 'PaymentsView',
    props: { ...owner, tab: 'failed' },
  },
  {
    key: 'payments-admin-plans',
    title: 'Payments · the product’s plans with Stripe’s prices',
    surface: 'admin',
    view: 'PaymentsView',
    props: {
      ...owner,
      tab: 'plans',
      plans: [
        ...paymentPlans,
        { key: 'playground_team', name: 'Team', description: null, price: null },
      ],
    },
  },
  {
    key: 'payments-admin-off',
    title: 'Payments · not set up: how to start, in test mode',
    surface: 'admin',
    view: 'PaymentsView',
    props: {
      ...owner,
      mode: 'off',
      counts: { active: 0, pastDue: 0, canceled: 0, failed: 0 },
      plans: paymentPlans.map((plan) => ({ ...plan, price: null })),
      subscriptions: [],
      failed: [],
    },
  },
];

export const paymentsFlows: Flow[] = [
  {
    key: 'subscribe-and-pay',
    title: 'A member subscribes, a payment fails, and the card is updated',
    steps: [
      {
        scene: 'payments-choose',
        caption: 'They pick a plan; Stripe’s Checkout takes the card, never the product.',
      },
      {
        scene: 'payments-confirming',
        caption: 'Back from Checkout, the page waits for Stripe’s report (seconds, by webhook).',
      },
      {
        scene: 'payments-subscribed',
        caption: 'The plan and its renewal; Stripe’s portal changes the plan or cancels.',
      },
      {
        scene: 'payments-failed',
        caption: 'A renewal fails: Stripe retries, and the member can update the card now.',
      },
      {
        scene: 'payments-admin-failed',
        caption: 'The Owner sees the failed payment until it is paid.',
      },
    ],
  },
];
