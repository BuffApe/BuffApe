// The wired screens against a fake API: the app's Plan and billing opens Stripe's Checkout and
// portal in the same tab, and back from Checkout waits for Stripe's report; the console's
// Payments reads the overview and both lists, and reads them again on retry.
import { createAdmin } from '@buffcore/admin-shell';
import { createAppShell } from '@buffcore/app-shell';
import { configureThemes } from '@buffcore/app-shell/themes';
import type { RouteDef } from '@buffcore/contracts';
import { getMe } from '@buffcore/contracts/identity';
import { themes } from '@buffcore/tokens';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import adminExtension from './admin/index.ts';
import appExtension, * as app from './app/index.ts';
import { BillingScreen } from './app/index.ts';
import {
  type Billing,
  checkEvents,
  getBilling,
  getOverview,
  listFailedPayments,
  listSubscriptions,
  openPortal,
  startCheckout,
} from './contract.ts';

const search = vi.hoisted(() => ({ params: {} as Record<string, string> }));
vi.mock('expo-router', () => ({
  useLocalSearchParams: () => search.params,
  router: { canGoBack: () => false, back: () => {}, replace: () => {} },
}));

const ACCOUNT = '01928c6e-0000-7000-8000-00000000a001';
const user = {
  id: '01928c6e-0000-7000-8000-000000000002',
  name: 'Ana Example',
  email: 'ana@example.test',
  emailVerified: true,
  locale: 'en',
  twoFactorEnabled: true,
};
const member = {
  user,
  operator: null,
  accounts: [{ id: ACCOUNT, displayId: 'A-1', role: 'owner', isPrimary: true }],
};
const operator = { user, operator: { roles: ['owner'], needsTwoFactor: false }, accounts: [] };

type Handler = (req: { params: Record<string, string>; body: unknown }) => {
  status?: number;
  body: unknown;
};
const pattern = (path: string) =>
  new RegExp(`^${path.replace(/:(\w+)/g, (_, name: string) => `(?<${name}>[^/]+)`)}$`);

/** A fake API answering by route, checking each body against the route's schemas. */
function fakeApi(routes: [RouteDef, Handler][]) {
  const calls: { route: RouteDef; body: unknown }[] = [];
  const fetch = (async (url: string, init: RequestInit = {}) => {
    const { pathname } = new URL(url);
    const method = init.method ?? 'GET';
    if (pathname === '/v1/events' || pathname === '/v1/errors') return new Response('{"ok":true}');
    const hit = routes.find(([r]) => r.method === method && pattern(r.path).test(pathname));
    if (!hit) return new Response('{"code":"not_found","messageKey":"x"}', { status: 404 });
    const [route, handler] = hit;
    const params = { ...pattern(route.path).exec(pathname)?.groups };
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    route.body?.parse(body);
    calls.push({ route, body });
    const answer = handler({ params, body });
    if ((answer.status ?? 200) === 200) route.response.parse(answer.body);
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, called: (route: RouteDef) => calls.filter((c) => c.route === route) };
}

const plans: Billing['plans'] = [
  {
    key: 'plus',
    name: 'Plus',
    description: null,
    price: { amount: 900, currency: 'usd', interval: 'month', every: 1 },
  },
  {
    key: 'credits',
    name: 'Credits',
    description: null,
    price: { amount: 500, currency: 'usd', interval: null, every: 1 },
  },
];
const none: Billing = {
  mode: 'test',
  plans,
  subscription: null,
  failed: null,
  paid: [],
  usage: [],
};
const subscribed: Billing = {
  ...none,
  subscription: {
    plan: 'plus',
    items: [{ plan: 'plus', quantity: 1 }],
    status: 'active',
    periodEnd: null,
    ending: false,
  },
};

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(() => {
  cleanup();
  search.params = {};
  vi.restoreAllMocks();
});

function openApp(routes: [RouteDef, Handler][], returnTo?: string) {
  const api = fakeApi([[getMe, () => ({ body: member })], ...routes]);
  const { AppShell } = createAppShell({
    api: { baseUrl: 'http://api.test', fetch: api.fetch },
    product: { name: 'Ledger', locales: ['en', 'es'] },
    extensions: [appExtension],
    dev: false,
  });
  render(
    <AppShell>
      <BillingScreen {...(returnTo === undefined ? {} : { returnTo })} />
    </AppShell>,
  );
  return api;
}

describe('the app: Plan and billing', () => {
  it('exports what a product reads its plans and prices from, outside this screen', () => {
    expect(app.getBilling).toBe(getBilling);
    expect(app.startCheckout).toBe(startCheckout);
    expect(app.Plan.array().parse(plans)).toEqual(plans);
    const t = (key: string, values?: Record<string, unknown>) => `${key} ${values?.amount}`;
    expect(
      app.priceText(t, 'en', { amount: 1200, currency: 'USD', interval: 'month', every: 1 }),
    ).toBe('payments.price.month $12.00');
  });

  it("chooses a plan and opens Stripe's Checkout in the same tab", async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const api = openApp([
      [getBilling, ({ params }) => ({ body: params.accountId === ACCOUNT ? none : null })],
      [startCheckout, () => ({ body: { url: 'https://checkout.stripe.com/c/pay/cs_test_1' } })],
    ]);
    fireEvent.click(await screen.findByRole('radio', { name: /Plus/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_1', '_self'),
    );
    expect(api.called(startCheckout)[0]?.body).toEqual({ plan: 'plus' });
    // A one-off purchase goes the same way.
    fireEvent.click(screen.getByRole('button', { name: 'Buy' }));
    await waitFor(() => expect(api.called(startCheckout)[1]?.body).toEqual({ plan: 'credits' }));
  });

  it('uses the supplied return path for a one-off purchase and shows a held checkout', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const api = openApp(
      [
        [getBilling, () => ({ body: none })],
        [
          startCheckout,
          () => ({ status: 202, body: { waiting: { itemId: 'item', displayId: 'AP-1' } } }),
        ],
      ],
      '/account',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Buy' }));
    expect(await screen.findByText('Checkout is waiting for approval.')).toBeTruthy();
    expect(api.called(startCheckout)[0]?.body).toEqual({ plan: 'credits', returnTo: '/account' });
    expect(open).not.toHaveBeenCalled();
  });

  it('back from Checkout, asks the worker to read now and waits until the plan shows', async () => {
    search.params = { paid: 'plus' };
    let reads = 0;
    const api = openApp([
      [getBilling, () => ({ body: ++reads > 1 ? subscribed : none })],
      [checkEvents, () => ({ body: { ok: true } })],
    ]);
    expect(await screen.findByText(/Stripe is confirming your payment/)).toBeTruthy();
    // While it waits, the plans aren't offered again: a second Checkout would pay twice.
    expect(screen.queryByText('Choose a plan')).toBeNull();
    expect(await screen.findByText('Your plan', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByText(/Stripe is confirming/)).toBeNull();
    expect(api.called(checkEvents)).toHaveLength(1);
  });

  it("opens Stripe's portal, and says why Stripe's page didn't open", async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    let refuse = true;
    openApp([
      [getBilling, () => ({ body: subscribed })],
      [
        openPortal,
        () =>
          refuse
            ? {
                status: 502,
                body: { code: 'provider_error', messageKey: 'payments.errors.provider' },
              }
            : { body: { url: 'https://billing.stripe.com/p/session/x' } },
      ],
    ]);
    fireEvent.click(await screen.findByRole('button', { name: 'Manage subscription' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
    refuse = false;
    fireEvent.click(screen.getByRole('button', { name: 'Manage subscription' }));
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith('https://billing.stripe.com/p/session/x', '_self'),
    );
  });

  it('says so when the billing cannot be read', async () => {
    openApp([
      [getBilling, () => ({ status: 503, body: { code: 'unavailable', messageKey: 'x' } })],
    ]);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Choose a plan')).toBeNull();
  });
});

describe('the console: Payments', () => {
  const row = {
    id: '01928c6e-7000-7000-8000-000000000311',
    accountId: ACCOUNT,
    email: 'ines.moreno@example.test',
    plan: 'plus',
    items: [{ plan: 'plus', quantity: 1 }],
    status: 'past_due' as const,
    periodEnd: null,
    ending: false,
  };
  const failed = {
    id: '01928c6e-7000-7000-8000-000000000301',
    accountId: ACCOUNT,
    email: 'tom.becker@example.test',
    plan: 'plus',
    amount: 900,
    currency: 'usd',
    status: 'failed' as const,
    at: '2026-10-20T12:00:00.000Z',
  };
  const counts = { active: 0, pastDue: 1, canceled: 0, failed: 1 };

  function openConsole(routes: [RouteDef, Handler][]) {
    window.history.replaceState(null, '', '/ext/payments');
    const api = fakeApi([[getMe, () => ({ body: operator })], ...routes]);
    const Admin = createAdmin({
      apiUrl: 'http://api.test',
      product: {
        name: 'ledger',
        buffcore: '0.6.0',
        platforms: ['web'],
        locales: ['en'],
        features: [],
      },
      extensions: [adminExtension],
      fetch: api.fetch,
    });
    render(<Admin />);
    return api;
  }

  it('shows the mode, the subscriptions, and the failed payments in their tab', async () => {
    openConsole([
      [getOverview, () => ({ body: { mode: 'test', plans, counts, usage: [] } })],
      [listSubscriptions, () => ({ body: { items: [row], nextCursor: null } })],
      [listFailedPayments, () => ({ body: { items: [failed], nextCursor: null } })],
    ]);
    expect(await screen.findByText('ines.moreno@example.test')).toBeTruthy();
    expect(screen.getAllByText('Test mode').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Payments').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Failed payments' }));
    expect(await screen.findByText('tom.becker@example.test')).toBeTruthy();
    expect(screen.getByText('$9.00')).toBeTruthy();
  });

  it('says when it cannot read, and reads again on retry', async () => {
    let up = false;
    const api = openConsole([
      [
        getOverview,
        () =>
          up
            ? { body: { mode: 'test', plans, counts, usage: [] } }
            : { status: 503, body: { code: 'unavailable', messageKey: 'core.errors.unavailable' } },
      ],
      [listSubscriptions, () => ({ body: { items: [row], nextCursor: null } })],
      [listFailedPayments, () => ({ body: { items: [], nextCursor: null } })],
    ]);
    expect(await screen.findByRole('alert')).toBeTruthy();
    up = true;
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('ines.moreno@example.test')).toBeTruthy();
    expect(api.called(getOverview).length).toBeGreaterThan(1);
  });
});
