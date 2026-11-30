import { AppError, type Ctx, outbound } from '@buffcore/server';

/**
 * Stripe's REST API, form-encoded, through `outbound(ctx)` (an extension's only way out: no SDK).
 * The version is pinned, so Stripe answers in the shapes `stripe.ts` reads whatever the account's
 * default version is.
 */
const API = 'https://api.stripe.com/v1';
export const STRIPE_VERSION = '2025-03-31.basil';

export type Params = Readonly<Record<string, string | readonly string[] | null | undefined>>;
export interface List<T> {
  data: T[];
  has_more: boolean;
}
export type StripeObject = Record<string, unknown>;

/** Stripe's parameters, form-encoded; a list repeats its name (`types[]=a&types[]=b`). */
export function formOf(params: Params): string {
  const form = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    for (const one of typeof value === 'string' ? [value] : value) form.append(name, one);
  }
  return form.toString();
}

export function stripeApi(key: string) {
  /** One call; Stripe's refusal is logged by its type and code only, and answered 502. */
  async function call<T>(
    ctx: Ctx,
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    params: Params = {},
    { missingIsFine = false, idempotencyKey = '' } = {},
  ): Promise<T | null> {
    const query = formOf(params);
    const posted = method === 'POST';
    const res = await outbound(ctx).request({
      method,
      url: posted || !query ? `${API}${path}` : `${API}${path}?${query}`,
      headers: {
        authorization: `Bearer ${key}`,
        'stripe-version': STRIPE_VERSION,
        ...(posted ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
        ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
      },
      ...(posted ? { body: query } : {}),
    });
    if (res.status === 404 && missingIsFine) return null;
    if (res.status >= 400) {
      let error: { type?: string; code?: string } | undefined;
      try {
        error = res.json<{ error?: { type?: string; code?: string } }>().error;
      } catch {
        // not Stripe's JSON: the status says enough
      }
      ctx.log.warn(
        { stripe: { status: res.status, type: error?.type, code: error?.code } },
        'stripe refused',
      );
      throw new AppError({
        code: 'provider_error',
        status: 502,
        messageKey: 'payments.errors.provider',
      });
    }
    return res.json<T>();
  }
  return {
    call,
    get: async <T>(ctx: Ctx, path: string, params?: Params) =>
      (await call<T>(ctx, 'GET', path, params)) as T,
    post: async <T>(ctx: Ctx, path: string, params: Params, idempotencyKey = '') =>
      (await call<T>(ctx, 'POST', path, params, { idempotencyKey })) as T,
    /** An object by its path; null when Stripe has none (deleted, or another account's). */
    find: (ctx: Ctx, path: string, params?: Params) =>
      call<StripeObject>(ctx, 'GET', path, params, { missingIsFine: true }),
  };
}
export type StripeApi = ReturnType<typeof stripeApi>;
