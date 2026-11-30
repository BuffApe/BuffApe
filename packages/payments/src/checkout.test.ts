// @vitest-environment node
import { defineProduct } from '@buffcore/config';
import { uuidv7 } from '@buffcore/db';
import { buffcoreModules } from '@buffcore/modules';
import {
  actAs,
  createProductTestApp,
  MINIMAL,
  member,
  owner,
  type TestApp,
} from '@buffcore/modules/testing';
import {
  type Actor,
  BUFFCORE_VERSION,
  defineExtension,
  offered,
  runAction,
  useAction,
} from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import payments, { paymentsSettings } from './server.ts';
import { fakeStripe, price, TEST_KEY } from './test/fake-stripe.ts';

const key = 'payments.start_checkout';
const accountId = MINIMAL.account.id;
const url = `/v1/ext/payments/accounts/${accountId}/checkout`;
const appUrl = 'https://app.example.test';
const returnTo = '/account/thanks';
const buyer = defineExtension({ key: 'buyer', description: 'A checkout caller.', uses: [key] });
const product = defineProduct({
  name: 'Checkout',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
  extensions: {
    buyer: { package: '@test/buyer', reads: [], hosts: [] },
    payments: { package: '@buffcore/payments', reads: ['contact'], hosts: ['api.stripe.com'] },
  },
});

describe('checkout from a member screen', () => {
  const stripe = fakeStripe();
  let t: TestApp;

  beforeAll(async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    stripe.prices.push(
      { ...price('once', 723, null), currency: 'eur' },
      { ...price('inactive', 132, null), active: false },
      price('undeclared', 1, null),
    );
    t = await createProductTestApp(
      {
        product,
        modules: [...buffcoreModules(product), payments, buyer],
        settings: {
          payments: {
            plans: { once: { name: 'test.once' }, inactive: { name: 'test.inactive' } },
            returnPaths: [returnTo],
          },
        },
      },
      { env: { APE_APP_URL: appUrl }, http: stripe.http },
    );
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await t?.close();
  });

  const fromExtension = (actor: Actor | null) =>
    useAction({ ...t.app.ctx({ actor }), extension: 'buyer' }, key, {
      params: { accountId },
      body: { plan: 'once' },
    });
  const fromScreen = (payload: object, headers = actAs(member)) =>
    t.server.inject({ method: 'POST', url, headers, payload });

  it('refuses an unlisted return path edited during approval', async () => {
    const calls = stripe.calls.length;
    const ctx = t.app.ctx({ actor: member });
    ctx.approval = { action: key, itemId: 'approval-1', approvedBy: owner.id };

    await expect(
      runAction(ctx, key, { params: { accountId }, body: { plan: 'once', returnTo: '/unlisted' } }),
    ).rejects.toMatchObject({
      code: 'validation_failed',
      messageKey: 'payments.errors.returnPath',
    });
    expect(stripe.calls).toHaveLength(calls);
  });

  it('offers a member their own checkout at the configured price through the shared action', async () => {
    expect(offered(t.app, key)).toBe(true);
    const other = uuidv7();
    const otherMember = { kind: 'member', id: uuidv7(), accountIds: [other] } as const;
    const viewer = { kind: 'member', id: uuidv7(), accountIds: [accountId] } as const;
    const em = t.app.orm.em.fork();
    await em.execute(
      'insert into accounts (id, display_id, kind, created_at) values (?, ?, ?, now())',
      [other, 'A-BUYER', 'default'],
    );
    for (const [account, person, role] of [
      [other, otherMember.id, 'owner'],
      [accountId, viewer.id, 'viewer'],
    ]) {
      await em.execute(
        'insert into account_members (id, account_id, user_id, role, created_at) values (?, ?, ?, ?, now())',
        [uuidv7(), account, person, role],
      );
    }
    const calls = stripe.calls.length;
    await expect(fromExtension(otherMember)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(fromExtension(viewer)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      fromExtension({ kind: 'operator', id: member.id, roles: ['owner'] }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(fromExtension(null)).rejects.toMatchObject({ code: 'unauthenticated' });
    await expect(
      fromExtension({ ...member, via: 'api-key', credentialId: 'key' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(fromExtension({ kind: 'agent', id: 'checkout-agent' })).rejects.toMatchObject({
      code: 'forbidden',
      details: { offered: false },
    });
    const machine = { kind: 'client', id: 'client', via: 'api-key' } as const;
    expect((await fromScreen({ plan: 'once' }, actAs(machine))).statusCode).toBe(403);
    await expect(fromExtension({ kind: 'system', id: 'system' })).rejects.toMatchObject({
      code: 'forbidden',
    });
    expect((await fromScreen({ plan: 'once' }, actAs(otherMember))).statusCode).toBe(403);
    expect((await fromScreen({ plan: 'once' }, {})).statusCode).toBe(401);

    for (const extra of [
      { amount: 1 },
      { price: 1 },
      { currency: 'usd' },
      { extra: true },
      { quantity: 2 },
    ]) {
      for (const payload of [
        { plan: 'once', ...extra },
        { items: [{ plan: 'once', quantity: 1 }], ...extra },
      ]) {
        expect((await fromScreen(payload)).json()).toMatchObject({ code: 'validation_failed' });
      }
    }
    for (const quantity of [0, -1, 1000]) {
      expect((await fromScreen({ items: [{ plan: 'once', quantity }] })).json()).toMatchObject({
        code: 'validation_failed',
      });
    }
    for (const extra of [{ amount: 1 }, { price: 1 }, { currency: 'usd' }, { extra: true }]) {
      expect(
        (await fromScreen({ items: [{ plan: 'once', quantity: 1, ...extra }] })).json(),
      ).toMatchObject({ code: 'validation_failed' });
    }
    expect((await fromScreen({ items: [{ plan: 'once', quantity: 2 }] })).statusCode).toBe(409);
    expect((await fromScreen({ plan: 'undeclared' })).json()).toMatchObject({ code: 'not_found' });
    expect(stripe.calls).toHaveLength(calls);
    expect((await fromScreen({ plan: 'inactive' })).json()).toMatchObject({
      code: 'price_missing',
    });
    expect(stripe.customers.size).toBe(0);

    await expect(fromExtension(member)).resolves.toEqual({
      done: { url: expect.stringMatching(/^https:\/\/checkout\.stripe\.com\//) },
    });
    expect(stripe.sent('/v1/customers').get('metadata[account_id]')).toBe(accountId);
    expect(Object.fromEntries(stripe.sent('/v1/checkout/sessions'))).toMatchObject({
      mode: 'payment',
      'line_items[0][price]': 'price_once',
      'line_items[0][quantity]': '1',
    });
    expect([...stripe.checkouts.values()][0]).toMatchObject({
      items: {
        data: [{ price: { id: 'price_once', unit_amount: 723, currency: 'eur' }, quantity: 1 }],
      },
    });
    const audits = await em.execute(
      'select object_id, actor_id, detail from audit_log where action = ? and result = ?',
      [key, 'ok'],
    );
    expect(audits).toEqual([{ object_id: accountId, actor_id: member.id, detail: null }]);
  });

  it('refuses anything outside the declared paths and keeps the default and exact return URLs', async () => {
    const calls = stripe.calls.length;
    for (const refused of [
      'https://evil.test/x',
      '//evil.test',
      '/\\evil.test',
      '/%2F%2Fevil.test',
      '/..//evil.test',
      '/ok/../../x',
      '/%2e%2e/x',
      '/./account/thanks',
      'javascript:',
      '/account/thanks\r\n',
      '/account/thanks#x',
      '/account/thanks?paid=other',
      '/account/thanks/more',
      '/account/Thanks',
      '/account/other',
    ]) {
      const response = await fromScreen({ plan: 'once', returnTo: refused });
      expect(response.statusCode, refused).toBe(400);
      expect(response.json()).toMatchObject({
        code: 'validation_failed',
        messageKey: 'payments.errors.returnPath',
      });
      expect(response.body).not.toContain(refused);
    }
    expect(stripe.calls).toHaveLength(calls);
    for (const invalid of [
      'relative',
      '//invalid',
      '/a/%2f',
      '/a/../b',
      '/a/./b',
      '/a\\b',
      '/a\n',
      '/a?x',
      '/a#x',
    ]) {
      expect(paymentsSettings.safeParse({ returnPaths: [invalid] }).success, invalid).toBe(false);
    }
    expect(paymentsSettings.parse({}).returnPaths).toEqual(['/payments']);
    const headers = { ...actAs(member), 'idempotency-key': 'checkout-with-return' };
    for (const body of [{ plan: 'once' }, { items: [{ plan: 'once', quantity: 1 }], returnTo }]) {
      expect((await fromScreen(body, headers)).statusCode).toBe(200);
      const back = `${appUrl}${'returnTo' in body ? returnTo : '/payments'}`;
      const form = stripe.sent('/v1/checkout/sessions');
      expect(form.get('cancel_url')).toBe(back);
      expect(form.get('success_url')).toBe(`${back}?paid=once`);
    }
    expect((await fromScreen({ plan: 'once', returnTo: '/unlisted' }, headers)).statusCode).toBe(
      400,
    );

    // Rules run for valid requests. Invalid input is refused before a rule can hold and save it.
    const rule = await t.server.inject({
      method: 'PUT',
      url: `/v1/admin/rules/${key}`,
      headers: actAs(owner),
      payload: { rules: [{ who: ['people'], do: 'approve' }] },
    });
    expect(rule.statusCode).toBe(200);
    expect((await fromScreen({ plan: 'once', returnTo })).json()).toMatchObject({
      code: 'rule_refused',
    });
    expect((await fromScreen({ plan: 'once', returnTo: '/unlisted' })).statusCode).toBe(400);
    expect((await fromScreen({ plan: 'unlisted', returnTo })).statusCode).toBe(404);
  });
});
