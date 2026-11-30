import type { AffiliatesSettings } from '@buffcore/affiliates';

/**
 * The playground's affiliate terms (BC-D34): a fifth of a plan's net, for a year after sign-up.
 * Silent, as every product starts: commission is computed, and nothing is announced or paid. The
 * link's redirect is the product's own module (`modules/links`).
 */
export const affiliates = {
  rates: { plan: 2000 },
  durationMonths: 12,
} satisfies Partial<AffiliatesSettings>;
