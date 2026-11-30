import { actAs, createProductTestApp, MINIMAL, member } from '@buffcore/modules/testing';
import { fakeHttp, offered } from '@buffcore/server';
import { expect, it, vi } from 'vitest';
import composition from './app.ts';
import { payments } from './payments.ts';

it('starts the configured one-off checkout from the billing screen with the listed return path', async () => {
  const plan = 'playground_credits';
  const [returnTo] = payments.returnPaths;
  const appUrl = 'https://app.example.test';
  const paymentUrl = 'https://checkout.example.test/session';
  const http = fakeHttp({
    [`GET https://api.stripe.com/v1/prices?active=true&limit=10&lookup_keys%5B%5D=${plan}`]: {
      body: {
        data: [
          { id: 'price_once', lookup_key: plan, unit_amount: 500, currency: 'usd', active: true },
        ],
      },
    },
    'POST https://api.stripe.com/v1/customers': { body: { id: 'cus_once' } },
    'POST https://api.stripe.com/v1/checkout/sessions': ({ body }) => {
      expect(Object.fromEntries(new URLSearchParams(String(body)))).toMatchObject({
        mode: 'payment',
        'line_items[0][price]': 'price_once',
        'line_items[0][quantity]': '1',
        success_url: `${appUrl}${returnTo}?paid=${plan}`,
        cancel_url: `${appUrl}${returnTo}`,
      });
      return { body: { url: paymentUrl } };
    },
  });
  vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fixture');
  try {
    const t = await createProductTestApp(composition, { http, env: { APE_APP_URL: appUrl } });
    try {
      expect(offered(t.app, 'payments.start_checkout')).toBe(true);
      const response = await t.server.inject({
        method: 'POST',
        url: `/v1/ext/payments/accounts/${MINIMAL.account.id}/checkout`,
        headers: actAs(member),
        payload: { plan, returnTo },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ url: paymentUrl });
    } finally {
      await t.close();
    }
  } finally {
    vi.unstubAllEnvs();
  }
});
