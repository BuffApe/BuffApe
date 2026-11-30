// @vitest-environment node
// Test mode by default: a test key works anywhere; a live key only in production.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { paymentsMode, providerOf } from './provider.ts';
import { formOf } from './stripe.ts';

const on = (APE_ENV: string) => ({ app: { env: { APE_ENV } } }) as never;

describe('the mode', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is off with no key, test with a test key, and live only in production', () => {
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    expect(paymentsMode(on('production'))).toBe('off');
    for (const key of ['sk_test_1', 'rk_test_1', ' sk_test_1 ']) {
      vi.stubEnv('STRIPE_SECRET_KEY', key);
      for (const env of ['development', 'staging', 'production'])
        expect(paymentsMode(on(env))).toBe('test');
    }
    for (const key of ['sk_live_1', 'rk_live_1', 'not-a-key']) {
      vi.stubEnv('STRIPE_SECRET_KEY', key);
      for (const env of ['development', 'test', 'staging']) {
        expect(paymentsMode(on(env))).toBe('refused');
        expect(() => providerOf(on(env))).toThrow('payments_off');
      }
      expect(paymentsMode(on('production'))).toBe('live');
    }
  });
});

describe("Stripe's form", () => {
  it('repeats a list, and leaves out what is unset', () => {
    expect(formOf({ a: 'x y', 'b[]': ['1', '2'], c: null, d: undefined })).toBe(
      'a=x+y&b%5B%5D=1&b%5B%5D=2',
    );
  });
});
