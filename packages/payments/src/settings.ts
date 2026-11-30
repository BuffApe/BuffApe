import { type App, settingsOf } from '@buffcore/server';
import { z } from 'zod';

export const DEFAULT_RETURN_PATH = '/payments';

// Accept canonical app paths so an exact comparison needs no URL decoding or normalization.
const returnPath = z
  .string()
  .max(512)
  .refine(
    (path) =>
      path.startsWith('/') &&
      !path.includes('//') &&
      !/[^a-zA-Z0-9/._~-]/.test(path) &&
      !path.split('/').some((segment) => segment === '.' || segment === '..'),
    'a relative app path without a query or fragment',
  );

/**
 * What a product sets for payments in its composition (`defineApp({ settings: { payments } })`).
 * A plan's key is its Stripe price's lookup key, so one setting works in test mode and live.
 */
export const paymentsSettings = z.object({
  returnPaths: z.array(returnPath).default([DEFAULT_RETURN_PATH]),
  /** Stripe price lookup keys to product-defined line types; an unmapped price is `plan`. */
  lineTypes: z.record(z.string(), z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/)).default({}),
  plans: z
    .record(
      z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, 'a lookup key: lower case, digits, - and _'),
      z.object({
        /** Translation keys, from the product's own catalog. */
        name: z.string().min(1),
        description: z.string().min(1).optional(),
        quantity: z.boolean().optional(),
        addOn: z.boolean().optional(),
      }),
    )
    .default({})
    // shortcut: Stripe looks up 10 prices in one call; page the lookup when a product needs more.
    .refine((plans) => Object.keys(plans).length <= 10, 'at most 10 plans'),
});
type ResolvedPaymentsSettings = z.infer<typeof paymentsSettings>;
export type PaymentsSettings = Omit<ResolvedPaymentsSettings, 'returnPaths'> & {
  returnPaths?: ResolvedPaymentsSettings['returnPaths'];
};

export const settingsOfPayments = (app: Pick<App, 'composition'>) =>
  settingsOf<ResolvedPaymentsSettings>(app, 'payments');
