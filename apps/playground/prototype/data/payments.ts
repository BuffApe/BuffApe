/** Synthetic billing for the payments extension's scenes: made up, never copied from real people. */
import type { PaymentsViewProps } from '@buffcore/payments/admin';
import type { Billing } from '@buffcore/payments/app';

export const paymentPlans: Billing['plans'] = [
  {
    key: 'playground_plus',
    name: 'Plus',
    description: 'Unlimited notes, and AI titles for each.',
    price: { amount: 900, currency: 'usd', interval: 'month', every: 1 },
  },
  {
    key: 'playground_pro',
    name: 'Pro',
    description: 'Everything in Plus, for a whole family.',
    price: { amount: 2900, currency: 'usd', interval: 'month', every: 1 },
  },
  {
    key: 'playground_credits',
    name: '100 AI credits',
    description: 'For the AI drafts, used as you go.',
    price: { amount: 500, currency: 'usd', interval: null, every: 1 },
  },
];

export const noBilling: Billing = {
  mode: 'test',
  plans: paymentPlans,
  subscription: null,
  failed: null,
  paid: [],
  usage: [],
};

const plusPlan = {
  plan: 'playground_plus',
  items: [{ plan: 'playground_plus', quantity: 1 }],
  status: 'active' as const,
  periodEnd: '2026-11-22T12:00:00.000Z',
  ending: false,
};

export const subscribedBilling: Billing = {
  ...noBilling,
  subscription: plusPlan,
  paid: ['playground_credits'],
};

export const endingBilling: Billing = {
  ...subscribedBilling,
  subscription: { ...plusPlan, ending: true },
};

export const failedPayment = {
  id: '01928c6e-7000-7000-8000-000000000301',
  plan: 'playground_plus',
  amount: 900,
  currency: 'usd',
  status: 'failed' as const,
  at: '2026-10-20T12:00:00.000Z',
};

export const pastDueBilling: Billing = {
  ...subscribedBilling,
  subscription: { ...plusPlan, status: 'past_due' },
  failed: failedPayment,
};

export const paymentsSubscriptions: PaymentsViewProps['subscriptions'] = [
  {
    id: '01928c6e-7000-7000-8000-000000000311',
    accountId: '01928c6e-7000-7000-8000-000000000321',
    email: 'ines.moreno@example.test',
    plan: 'playground_pro',
    items: [{ plan: 'playground_pro', quantity: 1 }],
    status: 'active',
    periodEnd: '2026-11-14T12:00:00.000Z',
    ending: false,
  },
  {
    id: '01928c6e-7000-7000-8000-000000000312',
    accountId: '01928c6e-7000-7000-8000-000000000322',
    email: 'tom.becker@example.test',
    plan: 'playground_plus',
    items: [{ plan: 'playground_plus', quantity: 1 }],
    status: 'past_due',
    periodEnd: '2026-10-20T12:00:00.000Z',
    ending: false,
  },
  {
    id: '01928c6e-7000-7000-8000-000000000313',
    accountId: '01928c6e-7000-7000-8000-000000000323',
    email: 'priya.nair@example.test',
    plan: 'playground_plus',
    items: [{ plan: 'playground_plus', quantity: 1 }],
    status: 'active',
    periodEnd: '2026-11-02T12:00:00.000Z',
    ending: true,
  },
  {
    id: '01928c6e-7000-7000-8000-000000000314',
    accountId: '01928c6e-7000-7000-8000-000000000324',
    email: 'sam.okafor@example.test',
    plan: 'playground_pro',
    items: [{ plan: 'playground_pro', quantity: 1 }],
    status: 'canceled',
    periodEnd: '2026-09-30T12:00:00.000Z',
    ending: false,
  },
];

export const paymentsFailed: PaymentsViewProps['failed'] = [
  {
    ...failedPayment,
    accountId: '01928c6e-7000-7000-8000-000000000322',
    email: 'tom.becker@example.test',
  },
];

export const paymentsCounts = { active: 2, pastDue: 1, canceled: 1, failed: 1 };
