import { type App, settingsOf } from '@buffcore/server';
import { z } from 'zod';

export const DEFAULT_RETURN_PATH = '/payments';

const lookupKey = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, 'a lookup key: lower case, digits, - and _');
const lineType = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);

/**
 * A metered price beside a plan: a Stripe price whose `recurring.usage_type` is `metered`, by its
 * lookup key, with the unit it counts (a translation key) and its paid lines' type (`usage`).
 */
const meteredSetting = z.object({
  unit: z.string().min(1),
  lineType: lineType.optional(),
});
export const USAGE_LINE_TYPE = 'usage';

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
  lineTypes: z.record(z.string(), lineType).default({}),
  plans: z
    .record(
      lookupKey,
      z.object({
        /** Translation keys, from the product's own catalog. */
        name: z.string().min(1),
        description: z.string().min(1).optional(),
        quantity: z.boolean().optional(),
        addOn: z.boolean().optional(),
        /** Usage billed by the unit with this plan, by Stripe price lookup key. */
        metered: z.record(lookupKey, meteredSetting).optional(),
      }),
    )
    .default({})
    // shortcut: Stripe looks up 10 prices in one call; page the lookup when a product needs more.
    .refine((plans) => Object.keys(plans).length <= 10, 'at most 10 plans')
    .refine((plans) => meteredKeys(plans).length <= 10, 'at most 10 metered prices')
    .refine(
      (plans) => !meteredKeys(plans).some((key) => Object.hasOwn(plans, key)),
      'a metered price is not also a plan',
    ),
});

type Plans = Readonly<Record<string, { metered?: Readonly<Record<string, unknown>> }>>;

/** Every metered price the plans name (or only these plans'), each once. */
export const meteredKeys = (plans: Plans, only?: readonly string[]) => [
  ...new Set(
    Object.entries(plans).flatMap(([plan, { metered }]) =>
      !only || only.includes(plan) ? Object.keys(metered ?? {}) : [],
    ),
  ),
];

/** A metered price's setting, from whichever plan names it; null for one no plan names. */
export function meteredPrice(
  plans: ResolvedPaymentsSettings['plans'],
  key: string,
): { unit: string; lineType: string } | null {
  for (const plan of Object.values(plans)) {
    const found = plan.metered && Object.hasOwn(plan.metered, key) ? plan.metered[key] : undefined;
    if (found) return { unit: found.unit, lineType: found.lineType ?? USAGE_LINE_TYPE };
  }
  return null;
}
type ResolvedPaymentsSettings = z.infer<typeof paymentsSettings>;
export type PaymentsSettings = Omit<ResolvedPaymentsSettings, 'returnPaths'> & {
  returnPaths?: ResolvedPaymentsSettings['returnPaths'];
};

export const settingsOfPayments = (app: Pick<App, 'composition'>) =>
  settingsOf<ResolvedPaymentsSettings>(app, 'payments');
