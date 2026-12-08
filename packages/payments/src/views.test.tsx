// The console's and the app's views, as HTML: every word from the catalogs, in English, Spanish
// and en-XA (no plain English left), each amount and date through Intl.
import { adminCatalog } from '@buffcore/admin-shell/catalogs';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import adminEn from './admin/i18n/en.ts';
import adminEs from './admin/i18n/es.json' with { type: 'json' };
import { PaymentsView } from './admin/PaymentsView.tsx';
import { BillingView } from './app/BillingView.tsx';
import appEn from './app/i18n/en.ts';
import appEs from './app/i18n/es.json' with { type: 'json' };
import type { Billing, Plan } from './contract.ts';

const html = (ui: ReactNode, locale = 'en') => {
  const translator = createI18n({
    catalogs: [adminCatalog, { en: adminEn, es: adminEs }, { en: appEn, es: appEs }],
    locale,
    pseudo: true,
  });
  return renderToStaticMarkup(<I18nProvider translator={translator}>{ui}</I18nProvider>);
};
const noop = () => {};
const words = (markup: string) => markup.replace(/<[^>]+>/g, ' ');

const plans: Plan[] = [
  {
    key: 'plus',
    name: 'Plus',
    description: 'Unlimited notes',
    price: { amount: 900, currency: 'usd', interval: 'month', every: 1 },
  },
  {
    key: 'pro',
    name: 'Pro',
    description: null,
    price: { amount: 9000, currency: 'usd', interval: 'year', every: 1 },
  },
  {
    key: 'credits',
    name: '100 credits',
    description: null,
    price: { amount: 500, currency: 'usd', interval: null, every: 1 },
  },
  { key: 'gold', name: 'Gold', description: null, price: null },
];
const billing: Billing = {
  mode: 'test',
  plans,
  subscription: null,
  failed: null,
  paid: [],
  usage: [],
};
const app = { billing, onSelect: noop, onCheckout: noop, onManage: noop, onBack: noop };
const plan = {
  plan: 'plus',
  items: [{ plan: 'plus', quantity: 1 }],
  status: 'active' as const,
  periodEnd: '2026-11-22T12:00:00Z',
  ending: false,
};
const subscribed: Billing = { ...billing, mode: 'live', subscription: plan, paid: ['credits'] };
const failed = {
  id: '01928c6e-7000-7000-8000-000000000301',
  plan: 'plus',
  amount: 900,
  currency: 'usd',
  status: 'failed' as const,
  at: '2026-10-20T12:00:00.000Z',
};
const admin = {
  mode: 'test' as const,
  counts: { active: 2, pastDue: 1, canceled: 1, failed: 1 },
  plans,
  tab: 'subscriptions' as const,
  onTab: noop,
  subscriptions: [
    {
      id: 'a',
      accountId: 'b',
      email: 'ada@example.test',
      plan: 'plus',
      items: [{ plan: 'plus', quantity: 1 }],
      status: 'active' as const,
      periodEnd: '2026-11-22T12:00:00Z',
      ending: false,
    },
    {
      id: 'c',
      accountId: 'd',
      email: null,
      plan: 'retired',
      items: [{ plan: 'retired', quantity: 1 }],
      status: 'past_due' as const,
      periodEnd: null,
      ending: false,
    },
    {
      id: 'e',
      accountId: 'f',
      email: 'eve@example.test',
      plan: 'pro',
      items: [{ plan: 'pro', quantity: 1 }],
      status: 'active' as const,
      periodEnd: '2027-01-01T12:00:00Z',
      ending: true,
    },
    {
      id: 'g',
      accountId: 'h',
      email: 'gus@example.test',
      plan: 'plus',
      items: [{ plan: 'plus', quantity: 1 }],
      status: 'canceled' as const,
      periodEnd: '2026-10-01T12:00:00Z',
      ending: false,
    },
  ],
  failed: [{ ...failed, accountId: 'b', email: 'ada@example.test' }],
};

describe('the billing screen', () => {
  it('offers the plans with their prices, to Checkout, in test mode', () => {
    const page = html(<BillingView {...app} selected="plus" />);
    for (const text of [
      'Choose a plan',
      'Plus',
      '$9.00 a month · Unlimited notes',
      '$90.00 a year',
    ])
      expect(page).toContain(text);
    expect(page).toContain('Test mode');
    expect(page).toContain('Continue to payment');
    // A plan with no price in Stripe isn't offered; a one-off is bought on its own.
    expect(page).not.toContain('Gold');
    expect(page).toContain('One-off purchases');
    expect(page).toContain('$5.00');
    expect(html(<BillingView {...app} />, 'es')).toContain('Elige un plan');
  });

  it('shows the plan the account is on, its date, and the way to the portal', () => {
    const page = html(<BillingView {...app} billing={subscribed} />);
    expect(page).toContain('Your plan');
    expect(page).toContain('Active');
    expect(page).toContain('Renews on Nov 22, 2026');
    expect(page).toContain('Manage subscription');
    expect(page).toContain('Paid');
    expect(page).not.toContain('Test mode');
    expect(page).not.toContain('Choose a plan');
    const ending = { ...subscribed, subscription: { ...plan, ending: true } };
    expect(html(<BillingView {...app} billing={ending} />)).toContain('Ends on Nov 22, 2026');
    const retired = { ...subscribed, subscription: { ...plan, plan: 'old' } };
    expect(html(<BillingView {...app} billing={retired} />)).toContain('old');
  });

  it('says when a payment failed, with the way to update the card', () => {
    const due = {
      ...subscribed,
      subscription: { ...plan, status: 'past_due' as const },
      failed,
    };
    const page = html(<BillingView {...app} billing={due} opening="portal" />);
    expect(page).toContain('Your last payment didn’t go through');
    expect(page).toContain('The payment of $9.00 on Oct 20, 2026 failed.');
    expect(page).toContain('Update card');
    expect(page).toContain('Payment due');
  });

  it('says when payments are off, when Stripe is confirming, and an error', () => {
    const off = html(<BillingView {...app} billing={{ ...billing, mode: 'off' }} />);
    expect(off).toContain('Payments aren’t set up yet.');
    expect(off).not.toContain('Choose a plan');
    expect(html(<BillingView {...app} confirming />)).toContain(
      'Stripe is confirming your payment',
    );
    expect(html(<BillingView {...app} error="Try later" />)).toContain('Try later');
  });
});

describe('the console', () => {
  it('shows the mode, the counts and the subscriptions with their state', () => {
    const page = html(<PaymentsView {...admin} />);
    for (const text of ['Test mode', 'Payment due', 'Ending', 'Ended', 'No address yet', 'retired'])
      expect(page).toContain(text);
    expect(page).toContain('Renews on Nov 22, 2026');
    expect(page).toContain('Ends on Jan 1, 2027');
    expect(page).toContain('Ended on Oct 1, 2026');
    expect(html(<PaymentsView {...admin} mode="live" />)).toContain('Live');
  });

  it('lists the failed payments and the plans, with a plan Stripe has no price for', () => {
    const failedTab = html(<PaymentsView {...admin} tab="failed" />);
    expect(failedTab).toContain('ada@example.test');
    expect(failedTab).toContain('$9.00');
    const plansTab = html(<PaymentsView {...admin} tab="plans" />);
    for (const text of ['No price in Stripe', 'Subscription', 'One-off', '$90.00 a year'])
      expect(plansTab).toContain(text);
    expect(html(<PaymentsView {...admin} tab="plans" plans={[]} />, 'es')).toContain(
      'El producto aún no tiene planes.',
    );
  });

  it('says how to set payments up, shows the state it is given, and more on request', () => {
    expect(html(<PaymentsView {...admin} mode="off" />)).toContain('STRIPE_SECRET_KEY');
    expect(html(<PaymentsView {...admin} mode="refused" />)).toContain('Live key refused');
    expect(html(<PaymentsView {...admin} state={<p>Loading it</p>} />)).not.toContain('ada@');
    expect(html(<PaymentsView {...admin} hasMore onMore={noop} />)).toContain('Show more');
  });
});

describe('every word from the catalogs', () => {
  it('leaves no plain English in en-XA', () => {
    const named = plans.map((p) => ({ ...p, key: 'x1', name: 'X', description: null }));
    const shown = words(
      html(<BillingView {...app} billing={{ ...billing, plans: named }} />, 'en-XA') +
        html(
          <PaymentsView {...admin} plans={named} subscriptions={[]} failed={[]} tab="plans" />,
          'en-XA',
        ),
    );
    expect(shown).not.toMatch(/\b[A-Za-z]{3,}\b/);
  });
});
